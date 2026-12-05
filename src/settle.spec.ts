import type { AddressInfo } from 'node:net';
import Mail from 'nodemailer/lib/mailer';
import { sim } from '../sim/server.ts';
import { addDays } from './app/texts';
import { createBooking, loadInventory } from './beds24/client';
import { guestFields } from './beds24/questions';
import { confirm } from './confirmation';
import site from './content/generated/site';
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
  // What the host was told of the given bookings, in order: the log's first line, which is mailed.
  // The simulator keeps earlier tests' sessions, which a run settles too.
  const logged = (...bookings: number[]) =>
    [vi.mocked(console.error), vi.mocked(console.log)]
      .flatMap(({ mock }) =>
        mock.calls.map(([one], i) => [mock.invocationCallOrder[i], String(one)]),
      )
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([, one]) => String(one))
      .filter((one) => bookings.some((booking) => one.includes(`\nBooking ${booking}`)));
  const told = (...bookings: number[]) => logged(...bookings).map((one) => one.split('\n')[0]);
  const mailed = () =>
    vi.mocked(Mail.prototype.sendMail).mock.calls.map(([mail]) => String(mail.text));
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
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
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

  it('tells the host once what Beds24 failed, without guest data, and when the timer settled it', async () => {
    const paid = await checkout();
    await pay(paid.session);
    const unpaid = await checkout();
    later(42);
    vi.stubEnv('BEDS24_URL', 'http://localhost:9/v2');
    await settle();
    await settle();
    expect(saved(paid.booking).status).toBe('new');
    expect(saved(unpaid.booking).status).toBe('new');
    expect(await marks(paid.session)).not.toHaveProperty('recorded');
    expect(await marks(unpaid.session)).not.toHaveProperty('released');
    // The newest session first.
    expect(told(paid.booking, unpaid.booking)).toEqual([
      'A booking is not paid, and Beds24 has not cancelled it and freed its week: the timer ' +
        'tries again every five minutes for a day',
      'A booking is paid in Stripe, but the payment is not recorded in Beds24: Beds24 may be ' +
        'unreachable or refuse it, as for a booking deleted meanwhile; the timer tries again ' +
        'every five minutes for a day',
    ]);
    // The log names the booking, the payment and the error; the mail none of them.
    expect(logged(paid.booking)[0]).toMatch(
      new RegExp(`\\nBooking ${paid.booking}, payment pi_\\w+ of 1290 EUR: .+$`),
    );
    expect(logged(unpaid.booking)[0]).toMatch(new RegExp(`\\nBooking ${unpaid.booking}: .+$`));
    expect([...vi.mocked(console.error).mock.calls, ...mailed()].join('\n')).not.toMatch(
      /Anna|Muster|anna@|cs_/,
    );
    vi.stubEnv('BEDS24_URL', `${origin()}/v2`);
    await settle();
    expect(saved(paid.booking).status).toBe('confirmed');
    expect(saved(unpaid.booking).status).toBe('cancelled');
    expect(told(paid.booking, unpaid.booking).slice(2)).toEqual([
      'A booking is cancelled now, and its week free',
      "A booking's payment is recorded in Beds24 now: check that its invoice holds it once, as " +
        'a try whose answer was lost may have recorded it too',
    ]);
    // Each was mailed, the failures and their ends, and no mail names the booking or the payment.
    expect(mailed()).toEqual(
      expect.arrayContaining(
        told(paid.booking, unpaid.booking).map((one) => `${one}\n\nSent by ${site.url}\n`),
      ),
    );
    expect(mailed().join('\n')).not.toMatch(
      new RegExp(`${paid.booking}|${unpaid.booking}|pi_|EUR`),
    );
  });

  it('tells the host to check the invoice where Beds24 saved a payment whose answer was lost', async () => {
    const { booking, session } = await checkout();
    await pay(session);
    later(42);
    const real = globalThis.fetch;
    const lost = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const answer = await real(url, init);
      if (String(init?.body).includes('"type":"payment"')) throw new Error('lost');
      return answer;
    });
    await settle();
    lost.mockRestore();
    await settle();
    // What ADR 18's decision 6 hands to the host: the second payment item is removed by hand.
    expect(saved(booking).invoiceItems.filter(({ type }) => type === 'payment')).toHaveLength(2);
    expect(told(booking).at(-1)).toContain('check that its invoice holds it once');
  });

  it('hands a session to the host in its last half hour, and tries it no more', async () => {
    const paid = await checkout();
    await pay(paid.session);
    const unpaid = await checkout();
    later(42);
    vi.stubEnv('BEDS24_URL', 'http://localhost:9/v2');
    await settle();
    later(23 * 60);
    await settle();
    await settle();
    expect(told(paid.booking, unpaid.booking).slice(2)).toEqual([
      'A booking is not paid, and the timer has stopped trying to free it: check in Beds24 that ' +
        'it is cancelled, and cancel it if not',
      'A booking is paid in Stripe, and the timer has stopped trying to settle it. To keep the ' +
        'stay, make sure in Beds24 that the booking is confirmed, holds this payment once on its ' +
        'invoice, and has had its confirmation sent. To give it up, refund the guest in Stripe ' +
        'and cancel the booking in Beds24',
    ]);
    // So that no try of the timer's crosses what the host does.
    vi.stubEnv('BEDS24_URL', `${origin()}/v2`);
    await settle();
    // Nor does the guest's return, such as a reload of the confirmation page.
    const reloaded = await confirm(paid.session, site.languages[0]);
    expect(reloaded).toMatchObject({ booking: paid.booking, recorded: false });
    expect(saved(paid.booking).status).toBe('new');
    expect(saved(paid.booking).invoiceItems.filter(({ type }) => type === 'payment')).toEqual([]);
    expect(saved(unpaid.booking).status).toBe('new');
    expect(told(paid.booking, unpaid.booking)).toHaveLength(4);
  });

  it('hands over a payment Beds24 has whose mark Stripe kept refusing, to send its confirmation', async () => {
    const { booking, session } = await checkout();
    await pay(session);
    later(42);
    const real = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) =>
      String(init?.body).includes('metadata%5Brecorded%5D')
        ? Promise.resolve(new Response(null, { status: 500 }))
        : real(url, init),
    );
    await settle();
    later(23 * 60);
    await settle();
    expect(saved(booking).status).toBe('confirmed');
    expect(saved(booking).notified).toBe(0);
    expect(told(booking).at(-1)).toContain('and has had its confirmation sent');
  });

  it('does not tell of a hold Beds24 cancelled while Stripe refuses its mark', async () => {
    const { booking } = await checkout();
    later(42);
    const real = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) =>
      String(init?.body).includes('metadata%5Breleased%5D')
        ? Promise.resolve(new Response(null, { status: 500 }))
        : real(url, init),
    );
    await settle();
    await settle();
    expect(saved(booking).status).toBe('cancelled');
    expect(told(booking)).toEqual([]);
  });

  it('records a payment once while its mark keeps failing, marks it later, and tells the host', async () => {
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
    expect(told(booking)).toEqual([
      'A booking is confirmed in Beds24, but its session in Stripe is not marked: the timer ' +
        'marks it and has Beds24 send its confirmation',
    ]);
    expect(saved(booking).notified).toBe(0);
    expect(await marks(session)).not.toHaveProperty('recorded');
    await settle();
    expect(saved(booking).invoiceItems.filter(({ type }) => type === 'payment')).toHaveLength(1);
    expect(saved(booking).notified).toBe(1);
    expect(await marks(session)).toHaveProperty('recorded', '1');
    expect(told(booking)[1]).toBe("A booking's session in Stripe is marked as recorded now");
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
    expect(told(booking)).toEqual([]);
  });

  it('tells the host once of a paid booking whose room has no page', async () => {
    const { booking, session } = await checkout(1);
    await pay(session);
    later(42);
    await settle();
    await settle();
    expect(saved(booking).status).toBe('new');
    expect(told(booking)).toEqual([
      'A booking is paid in Stripe, but the payment is not recorded in Beds24: its room is on no ' +
        'page: record the payment in Beds24 by hand',
    ]);
    expect(logged(booking)[0]).toMatch(/: room 1 is on no page$/);
    expect(
      vi.mocked(console.error).mock.calls.filter(([one]) => String(one).includes(String(booking))),
    ).toHaveLength(1);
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
    expect(logged(booking)).toEqual([
      'A booking is confirmed, but Beds24 may not have sent its confirmation: its answer was ' +
        'refused or lost. Make sure the guest has it, and send it from Beds24 if not\n' +
        `Booking ${booking}: Beds24 answered 500 to the confirmation of booking ${booking}`,
    ]);
  });

  it('tells the host of a mark that may be lost, without guest data', async () => {
    const { booking, session } = await checkout();
    await pay(session);
    later(42);
    const real = globalThis.fetch;
    // Stripe saves the mark, and its answer and the next read of the session are lost.
    let marked = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const mark = String(init?.body).includes('metadata%5Brecorded%5D');
      if (mark) await real(url, init);
      marked ||= mark;
      return marked && String(url).endsWith(session)
        ? new Response(null, { status: 500 })
        : real(url, init);
    });
    await settle();
    expect(saved(booking).notified).toBe(0);
    expect(told(booking)).toEqual([
      'A booking is confirmed in Beds24, but its session in Stripe is not marked, or its mark ' +
        'was lost: if the session has the metadata `recorded`, send its confirmation from ' +
        'Beds24; if not, the timer marks it and sends it',
    ]);
    expect(logged(booking)[0]).not.toMatch(/Anna|Muster|anna@|cs_/);
    vi.mocked(globalThis.fetch).mockRestore();
    await settle();
    expect(told(booking)[1]).toBe(
      "A booking's session in Stripe has its mark after all, so its confirmation was not sent: " +
        'send it from Beds24',
    );
    expect(saved(booking).notified).toBe(0);
  });

  it('fails a run where Stripe has no list of sessions', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));
    await expect(settle()).rejects.toThrow('Stripe answered 404 to the recent sessions');
  });
});
