import type { AddressInfo } from 'node:net';
import type { Request, Response } from 'express';
import Mail from 'nodemailer/lib/mailer';
import { sim } from '../sim/server.ts';
import { bookingStep } from './booking-step';
import site from './content/generated/site';
import { inventory } from './inventory';

// The form's post against the simulator, where Beds24 or Stripe fail on the way.
describe('the booking step when a call fails', () => {
  const server = sim().listen(0);
  const origin = () => `http://localhost:${(server.address() as AddressInfo).port}`;
  const [language] = site.languages;
  const apartment = site.apartments.find(({ roomId }) => roomId === 9001012)!;
  const mailed = () => vi.mocked(Mail.prototype.sendMail).mock.calls.map(([mail]) => mail.subject);
  let client = 0;

  // A free week of the apartment, booked by a guest who answers what is required.
  const post = async () => {
    const { rooms, days } = await inventory();
    const list = days[apartment.roomId];
    const index = list.findIndex(
      (day, i) =>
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
    const questions = rooms.find(({ id }) => id === apartment.roomId)!.questions!;
    const body = Object.fromEntries(
      questions.map(({ key }) => [`answers.${key}`, answers[key] ?? '']),
    );
    const redirect = vi.fn();
    await bookingStep(language)(
      {
        params: { slug: apartment.slug },
        originalUrl: `/book?arrival=${list[index].date}&adults=2`,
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

  it('tells the host of a booking whose answer was lost, naming the room and the stay', async () => {
    failing((url, body) => url.endsWith('/bookings') && body.includes('"status":"new"'));
    const { arrival, to } = await post();
    expect(to).toContain('problem=busy');
    // Beside the demo's property whose booking is closed, mailed on the first load.
    expect(mailed()).toContain(
      `The booking step for room ${apartment.roomId} from ${arrival}: ` +
        `Beds24 did not answer a booking of room ${apartment.roomId}: ` +
        'if Beds24 has a new booking of this stay from the API, without a payment and over an ' +
        'hour old, cancel it: a younger one may be a guest who is paying',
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
    expect(mailed()).toContainEqual(
      expect.stringMatching(/^Booking \d+ is held without a checkout: cancel it in Beds24$/),
    );
  });
});
