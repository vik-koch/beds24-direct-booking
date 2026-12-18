import type { AddressInfo } from 'node:net';
import type { Request, Response } from 'express';
import Mail from 'nodemailer/lib/mailer';
import { sim } from '../sim/server.ts';
import { dayOf } from './app/season';
import { addDays } from './app/texts';
import type { FreeWeeks } from './beds24/weeks';
import { bookingStep, holdLimit, returning } from './booking-step';
import site from './content/generated/site';
import { inventory, shownWeeks } from './inventory';
import { counted } from './limit';

// The form's post against the simulator, where Beds24 or Stripe fail on the way.
describe('the booking step when a call fails', () => {
  const server = sim().listen(0);
  const origin = () => `http://localhost:${(server.address() as AddressInfo).port}`;
  const [language] = site.languages;
  const apartment = site.apartments.find(({ roomId }) => roomId === 9001012)!;
  const mailed = () => vi.mocked(Mail.prototype.sendMail).mock.calls.map(([mail]) => mail.subject);
  let client = 0;

  // A free week the calendar offers, booked by a guest who answers what is required.
  const post = async (week = (arrival: string) => arrival) => {
    const { rooms, days } = await inventory();
    const room = rooms.find(({ id }) => id === apartment.roomId)!;
    const earliest = addDays(dayOf(new Date()), room.leadDays);
    const list = days[apartment.roomId];
    const index = list.findIndex(
      (day, i) =>
        day.date >= earliest &&
        day.changeover &&
        new Date(day.date).getUTCDay() === 6 &&
        list.slice(i, i + 7).every(({ free }) => free),
    );
    const answers: Record<string, string> = {
      firstName: 'Anna',
      lastName: 'Muster',
      email: 'anna@example.com',
      phone: '+43 664 1234567',
      countrySelect: 'AT',
    };
    const questions = room.questions!;
    const body = Object.fromEntries(
      questions.map(({ key }) => [`answers.${key}`, answers[key] ?? '']),
    );
    const redirect = vi.fn();
    await bookingStep(language)(
      {
        params: { slug: apartment.slug },
        originalUrl: `/book?arrival=${week(list[index].date)}&adults=2`,
        body: { ...body, attempt: 'a1b2c3d4e5' },
        get: () => 'localhost',
        protocol: 'http',
        ip: `10.0.0.${++client}`,
      } as unknown as Request,
      { redirect } as unknown as Response,
    );
    return { arrival: list[index].date, to: String(redirect.mock.calls[0][1]) };
  };
  // Every other call reaches the simulator.
  const failing = (fails: (url: string, body: string) => boolean) => {
    const real = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) =>
      fails(String(url), String(init?.body)) ? Promise.reject(new Error('lost')) : real(url, init),
    );
  };

  beforeEach(() => {
    vi.stubEnv('BEDS24_URL', `${origin()}/v2`);
    vi.stubEnv('BEDS24_REFRESH_TOKEN', 'simulator');
    vi.stubEnv('STRIPE_URL', origin());
    vi.stubEnv('STRIPE_KEY', 'simulator');
    vi.stubEnv('SMTP_URL', 'smtp://alerts:key@smtp.example.com:587');
    vi.stubEnv('ALERT_TO', 'host@example.com');
    vi.spyOn(Mail.prototype, 'sendMail').mockResolvedValue({} as never);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  afterAll(() => server.close());

  it('tells the host of a booking whose answer was lost, the room and the stay in the log only', async () => {
    failing((url, body) => url.endsWith('/bookings') && body.includes('"status":"new"'));
    const { arrival, to } = await post();
    expect(to).toContain('problem=busy');
    const message =
      'Beds24 refused a new booking, or its answer was lost: the log names the room and ' +
      'arrival. If Beds24 has a new booking of that stay from the API, without a payment and ' +
      'over an hour old, cancel it: a younger one may be a guest who is paying';
    // Beside the demo's property whose booking is closed, mailed on the first load.
    expect(mailed()).toContain(message);
    expect(console.error).toHaveBeenCalledWith(
      `${message}\nThe booking step for room ${apartment.roomId} from ${arrival}: ` +
        `Beds24 did not answer a booking of room ${apartment.roomId}`,
    );
  });

  it('tells the host of a booking held without a checkout', async () => {
    failing(
      (url, body) =>
        url.endsWith('/checkout/sessions') ||
        (url.endsWith('/bookings') && body.includes('cancelled')),
    );
    const { to } = await post();
    expect(to).toContain('problem=busy');
    const message = 'A booking is held without a checkout: cancel it in Beds24';
    expect(mailed()).toContain(message);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringMatching(`^${message}\nBooking \\d+: Beds24 did not answer .+$`),
    );
  });

  it('books no week the calendar does not offer, as one arriving midweek', async () => {
    await shownWeeks();
    const fetched = vi.spyOn(globalThis, 'fetch');
    const { to } = await post((arrival) => addDays(arrival, 3));
    expect(to).not.toContain('problem=');
    expect(fetched.mock.calls.map(([url]) => String(url))).not.toContainEqual(
      expect.stringMatching(/offers|bookings/),
    );
  });

  it('counts the free weeks of the apartments it can book, a third of them', () => {
    const column = (prices: (number | null)[]) => prices.map((price) => ({ prices: [price, 9] }));
    const weeks = {
      apartments: [{ bookable: true }, { bookable: false }],
      seasons: [{ weeks: column([1, 2, null, 3]) }, { weeks: column([4, 5, 6, 7, null]) }],
    } as unknown as FreeWeeks;
    expect(holdLimit(weeks)).toBe(3);
  });

  it('lets a client return from Stripe Checkout 30 times an hour', () => {
    const next = vi.fn();
    const sendStatus = vi.fn();
    const back = (query: object) =>
      returning(
        { query, ip: '2001:db8:1:2::7' } as unknown as Request,
        { sendStatus } as unknown as Response,
        next,
      );
    for (let i = 0; i < 30; i++) back({ session: 'cs_test_1' });
    back({ cancelled: 'a1b2c3d4e5' });
    expect(sendStatus).toHaveBeenCalledExactlyOnceWith(429);
    back({});
    expect(next).toHaveBeenCalledTimes(31);
  });

  // Last, as it spends the property's budget for the hour.
  it('holds at most a third of the weeks shown free in an hour, a post that holds none not counted', async () => {
    // The weeks the tests before hold are shown as such.
    await inventory.renew();
    const most = holdLimit(await shownWeeks());
    while (counted('holds', '', most - 1));
    failing((url) => url.includes('/offers'));
    expect((await post()).to).toContain('problem=busy');
    vi.mocked(globalThis.fetch).mockRestore();
    expect((await post()).to).not.toContain('problem=');
    const alerted =
      'Bookings are being started for a quarter of the free weeks within an hour, and the ' +
      'booking step takes no more: if the starts do not come from guests, ask the developer ' +
      'for a check that they are people';
    expect(mailed()).not.toContain(alerted);
    expect((await post()).to).toContain('problem=busy');
    expect(mailed()).toContain(alerted);
  });
});
