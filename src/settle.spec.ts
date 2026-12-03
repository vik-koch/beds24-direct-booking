import type { AddressInfo } from 'node:net';
import Mail from 'nodemailer/lib/mailer';
import { sim } from '../sim/server.ts';
import { addDays, createBooking, loadInventory } from './beds24/client';
import { guestFields } from './beds24/questions';
import { loadTexts } from './content/generated/texts';
import { settle } from './settle';
import { createCheckout, readSession } from './stripe';

// Against the simulator, with only the clock moved on: a session expires 31 minutes after it is
// made, and is settled ten minutes later.
describe('the timer that settles payments', () => {
  const server = sim().listen(0);
  const origin = () => `http://localhost:${(server.address() as AddressInfo).port}`;
  const minute = 60_000;
  const charges = [{ description: 'Stay from 3 to 10 July', qty: 1, amount: 1290 }];
  const roomId = 9001012;

  // A week held in Beds24 and its session, as the booking step makes them, for a guest who booked
  // in German.
  const checkout = async (pageRoom = roomId) => {
    const { days } = await loadInventory('2027-06-05', '2027-09-30', ['de', 'en'], guestFields);
    const list = days[roomId];
    const index = list.findIndex(
      (day, i) =>
        day.changeover &&
        new Date(day.date).getUTCDay() === 6 &&
        list.slice(i, i + 7).every(({ free }) => free),
    );
    const arrival = list[index].date;
    const stay = { roomId, arrival, departure: addDays(arrival, 7), adults: 2, children: 0 };
    const guest = { firstName: 'Anna', lastName: 'Muster', email: 'anna@example.com' };
    const booking = (await createBooking(stay, [], 0, guest, 'de', charges)) as number;
    const url = await createCheckout({
      hold: {
        booking,
        roomId: pageRoom,
        arrival,
        adults: 2,
        ages: [],
        attempt: 'a1b2c3d4',
        language: 'de',
      },
      currency: 'EUR',
      charges,
      language: 'de-AT',
      email: guest.email,
      success: 'http://localhost/de/buchung',
      cancel: 'http://localhost/de/wohnungen/farn/buchen',
    });
    return { booking, session: url.split('/').at(-1)! };
  };
  const pay = (session: string) =>
    fetch(`${origin()}/simulated-checkout/${session}`, {
      method: 'POST',
      body: new URLSearchParams({ action: 'pay' }),
      redirect: 'manual',
    });
  const saved = (booking: number) => server.bookings.get(booking)!;
  const marks = async (session: string) => (await readSession(session))!.metadata;
  const later = (minutes: number) => vi.advanceTimersByTime(minutes * minute);
  const mailed = () =>
    vi.mocked(Mail.prototype.sendMail).mock.calls.map(([mail]) => `${mail.subject}\n${mail.text}`);

  beforeEach(() => {
    vi.stubEnv('BEDS24_URL', `${origin()}/v2`);
    vi.stubEnv('BEDS24_REFRESH_TOKEN', 'simulator');
    vi.stubEnv('STRIPE_URL', origin());
    vi.stubEnv('STRIPE_KEY', 'simulator');
    vi.stubEnv('SMTP_URL', 'smtp://alerts:key@smtp.example.com:587');
    vi.stubEnv('ALERT_TO', 'host@example.com');
    vi.spyOn(Mail.prototype, 'sendMail').mockResolvedValue({} as never);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });
  afterAll(() => server.close());

  it("records a session paid without the guest's return once, in the guest's language", async () => {
    const { booking, session } = await checkout();
    await pay(session);
    later(42);
    await settle();
    await settle();
    const { book } = await loadTexts['de']();
    expect(saved(booking).status).toBe('confirmed');
    expect(saved(booking).invoiceItems.filter(({ type }) => type === 'payment')).toEqual([
      { type: 'payment', qty: 1, description: book.lines.payment, amount: 1290 },
    ]);
    expect(saved(booking).notified).toBe(1);
    expect(await marks(session)).toHaveProperty('recorded', '1');
  });

  it("frees an unpaid session's week once it expired, past another's session", async () => {
    const { booking, session } = await checkout();
    // A session someone else made on the same Stripe account, with metadata of its own. The
    // simulator lists the newest first, so the run meets it before the hold.
    await fetch(`${origin()}/v1/checkout/sessions`, {
      method: 'POST',
      headers: { Authorization: 'Bearer simulator' },
      body: new URLSearchParams({
        mode: 'payment',
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': 'eur',
        'line_items[0][price_data][unit_amount]': '100',
        'line_items[0][price_data][product_data][name]': 'Other',
        'metadata[booking]': '1',
        'metadata[ages]': '5, 1',
        success_url: 'http://localhost/a',
        cancel_url: 'http://localhost/b',
      }),
    });
    later(42);
    await settle();
    expect(saved(booking).status).toBe('cancelled');
    expect(await marks(session)).toHaveProperty('released', '1');
  });

  it('leaves a session alone until ten minutes past its expiry time', async () => {
    const { booking, session } = await checkout();
    await pay(session);
    const unpaid = await checkout();
    later(40);
    await settle();
    expect(saved(booking).status).toBe('new');
    expect(saved(unpaid.booking).status).toBe('new');
    expect(await marks(session)).not.toHaveProperty('recorded');
    later(2);
    await settle();
    expect(saved(booking).status).toBe('confirmed');
    expect(saved(unpaid.booking).status).toBe('cancelled');
  });

  it('logs what Beds24 failed without guest data, and tries again on the next run', async () => {
    const paid = await checkout();
    await pay(paid.session);
    const unpaid = await checkout();
    later(42);
    vi.stubEnv('BEDS24_URL', 'http://localhost:9/v2');
    await settle();
    expect(saved(paid.booking).status).toBe('new');
    expect(saved(unpaid.booking).status).toBe('new');
    expect(await marks(paid.session)).not.toHaveProperty('recorded');
    expect(await marks(unpaid.session)).not.toHaveProperty('released');
    const logged = vi.mocked(console.error).mock.calls.join('\n');
    expect(logged).toContain(`booking ${paid.booking}`);
    expect(logged).toContain(`booking ${unpaid.booking}`);
    expect(logged).not.toMatch(/Anna|Muster|example\.com|cs_/);
    // The timer settles both later.
    expect(mailed()).toEqual([]);
    vi.stubEnv('BEDS24_URL', `${origin()}/v2`);
    await settle();
    expect(saved(paid.booking).status).toBe('confirmed');
    expect(saved(unpaid.booking).status).toBe('cancelled');
  });

  it('records a payment once while its mark keeps failing, and marks it later', async () => {
    const { booking, session } = await checkout();
    await pay(session);
    later(42);
    const real = globalThis.fetch;
    const refused = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((url, init) =>
        String(init?.body).includes('metadata%5Brecorded%5D')
          ? Promise.resolve(new Response(null, { status: 500 }))
          : real(url, init),
      );
    await settle();
    await settle();
    refused.mockRestore();
    expect(mailed()).toEqual([]);
    expect(saved(booking).notified).toBe(0);
    expect(await marks(session)).not.toHaveProperty('recorded');
    await settle();
    expect(saved(booking).invoiceItems.filter(({ type }) => type === 'payment')).toHaveLength(1);
    expect(saved(booking).notified).toBe(1);
    expect(await marks(session)).toHaveProperty('recorded', '1');
  });

  it('sends the confirmation of a mark Stripe saved but whose answer was lost', async () => {
    const { booking, session } = await checkout();
    await pay(session);
    later(42);
    const real = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const answer = await real(url, init);
      return String(init?.body).includes('metadata%5Brecorded%5D')
        ? new Response(null, { status: 500 })
        : answer;
    });
    await settle();
    await settle();
    expect(saved(booking).invoiceItems.filter(({ type }) => type === 'payment')).toHaveLength(1);
    expect(saved(booking).notified).toBe(1);
  });

  it('tells the host once of a paid booking whose room has no page, and logs it each run', async () => {
    const { booking, session } = await checkout(1);
    await pay(session);
    later(42);
    await settle();
    await settle();
    expect(saved(booking).status).toBe('new');
    const message =
      `Settling booking ${booking}: room 1 is on no page: ` + 'record its payment in Beds24';
    expect(vi.mocked(console.error).mock.calls.filter(([one]) => one === message)).toHaveLength(2);
    expect(mailed()).toEqual([expect.stringMatching(`^${message}\n`)]);
  });

  it('tells the host of a confirmation Beds24 did not send', async () => {
    const { booking, session } = await checkout();
    await pay(session);
    later(42);
    const real = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) =>
      String(init?.body).includes('notifyGuest')
        ? Promise.resolve(new Response(null, { status: 500 }))
        : real(url, init),
    );
    await settle();
    expect(saved(booking).status).toBe('confirmed');
    expect(mailed()).toEqual([
      expect.stringMatching(
        `^Beds24 answered 500 to the confirmation of booking ${booking}: ` +
          `booking ${booking} is confirmed: send its confirmation from Beds24\n`,
      ),
    ]);
  });

  it('tells the host of a mark that may be lost, without guest data', async () => {
    const { booking, session } = await checkout();
    await pay(session);
    later(42);
    const real = globalThis.fetch;
    let marked = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
      marked ||= String(init?.body).includes('metadata%5Brecorded%5D');
      return marked && String(url).endsWith(session)
        ? Promise.resolve(new Response(null, { status: 500 }))
        : real(url, init);
    });
    await settle();
    expect(saved(booking).notified).toBe(0);
    expect(mailed()).toHaveLength(1);
    expect(mailed()[0]).toContain(
      `booking ${booking} is confirmed: if its session in Stripe has the metadata \`recorded\`, ` +
        'send its confirmation from Beds24',
    );
    expect(mailed()[0]).not.toMatch(/Anna|Muster|example\.com|cs_/);
  });

  it('fails a run where Stripe has no list of sessions', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));
    await expect(settle()).rejects.toThrow('Stripe answered 404 to the recent sessions');
  });
});
