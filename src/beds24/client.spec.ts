import type { AddressInfo } from 'node:net';
import Mail from 'nodemailer/lib/mailer';
import { sim } from '../../sim/server.ts';
import { addDays } from '../app/texts';
import { listingOf, loadInventory, multiplier, questionsOf } from './client';
import { guestFields } from './questions';

// Booking settings as the site takes them: the full price at booking, and a name and an e-mail.
const bookable = {
  bookingQuestions: {
    guestFirstName: { usage: 'compulsory', order: 1 },
    guestLastName: { usage: 'compulsory', order: 2 },
    guestEmail: { usage: 'compulsory', order: 3 },
  },
  bookingRules: {
    bookingType: 'confirmedWithDepositCollection1',
    bookingNearType: null,
    bookingNearTypeDays: null,
    bookingExceptionalType: null,
    bookingExceptionalTypeStart: null,
    bookingExceptionalTypeEnd: null,
  },
  paymentCollection: {
    depositPayment1: {
      fixedAmount: 0,
      variableAmount: { type: 'percentage', percentageValue: 100 },
    },
    depositPayment2: { fixedAmount: 0, variableAmount: { type: 'percentage', percentageValue: 0 } },
  },
};

describe('loadInventory', () => {
  const properties = {
    success: true,
    type: 'property',
    data: [
      {
        id: 1,
        currency: 'EUR',
        address: 'Musterweg 1',
        city: 'Saalbach',
        state: 'Salzburg',
        postcode: '5753',
        country: 'AT',
        checkInStart: '16:00',
        checkInEnd: '20:00',
        checkOutEnd: '10:00',
        permit: ' 00000-000001 ',
        featureCodes: [['WIFI'], ['PARKING_PAID']],
        texts: [
          { language: 'de', houseRules: 'Nachtruhe ab 22 Uhr. \r\n' },
          { language: 'en', houseRules: '' },
        ],
        bookingPageMultiplier: '*0.9',
        ...bookable,
        upsellItems: [
          { index: 1, type: 'notUsed', amount: 0, per: 'booking', period: 'oneTime' },
          { index: 2, type: 'obligatory', amount: 2.5, per: 'adult', period: 'daily' },
        ],
        roomTypes: [
          {
            id: 11,
            maxPeople: 4,
            maxAdult: null,
            maxChildren: 3,
            roomSize: 61,
            featureCodes: [['BEDROOM', 'BED_DOUBLE'], ['BOOT_DRYER']],
            texts: [
              {
                language: 'de',
                contentHeadline: 'Für vier ',
                contentDescription: 'Zwei Schlafzimmer.',
                roomDescription: '<p><b>61 m²</b> mit Balkon.<br></p>',
              },
              {
                language: 'en',
                contentHeadline: '',
                contentDescription: '',
                roomDescription: '<p><br></p>',
              },
            ],
            priceRules: [{ id: 1, minDaysUntilCheckin: 7 }, { id: 2 }],
          },
        ],
      },
      // Without any text, Beds24 leaves the key out; of its times only the latest arrival is set.
      {
        id: 2,
        currency: 'EUR',
        address: '',
        city: 'Saalbach',
        state: '',
        postcode: '',
        country: 'AT',
        checkInStart: '',
        checkInEnd: '18:00',
        checkOutEnd: '',
        permit: '',
        featureCodes: [],
        // Taken on request, which the site does not do.
        ...bookable,
        bookingRules: { ...bookable.bookingRules, bookingType: 'requestWithManualConfirmation' },
        roomTypes: [
          {
            id: 21,
            // No children are asked for.
            maxPeople: 2,
            maxAdult: null,
            maxChildren: null,
            roomSize: 34,
            featureCodes: [],
            texts: [
              { language: 'de', contentHeadline: '', contentDescription: '', roomDescription: '' },
            ],
          },
        ],
      },
    ],
  };
  const calendars = {
    success: true,
    type: 'calendar',
    data: [
      {
        roomId: 11,
        calendar: [
          {
            from: '2027-01-01',
            to: '2027-01-01',
            numAvail: 1,
            minStay: 7,
            maxStay: 28,
            override: 'none',
            price1: 150.5,
          },
          {
            from: '2027-01-02',
            to: '2027-01-04',
            numAvail: 0,
            minStay: 7,
            maxStay: 28,
            override: 'noCheckInOrCheckOut',
          },
        ],
      },
    ],
  };
  const answer = (status: number, ...bodies: object[]) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/authentication/token')
          ? Response.json({ token: 'secret', expiresIn: 86_400 })
          : new Response(JSON.stringify(url.includes('calendar') ? bodies[1] : bodies[0]), {
              status,
            }),
      ),
    );
  beforeEach(() => {
    vi.stubEnv('BEDS24_URL', 'http://beds24.test/v2');
    vi.stubEnv('BEDS24_REFRESH_TOKEN', 'refresh');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('maps rooms, their lead time, multiplier, tax and questions, and every day asked for', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    answer(200, properties, calendars);
    const { rooms, days } = await loadInventory(
      '2027-01-01',
      '2027-01-05',
      ['de', 'en'],
      guestFields,
    );
    expect(rooms).toEqual([
      {
        id: 11,
        propertyId: 1,
        maxPeople: 4,
        asksChildren: true,
        size: 61,
        bedrooms: 1,
        bathrooms: 0,
        beds: { DOUBLE: 1 },
        currency: 'EUR',
        leadDays: 7,
        multiplier: 0.9,
        tax: { amount: 2.5, per: 'night' },
        address: {
          street: 'Musterweg 1',
          city: 'Saalbach',
          region: 'Salzburg',
          postcode: '5753',
          country: 'AT',
        },
        permit: '00000-000001',
        checkIn: { from: '16:00', until: '20:00' },
        checkOut: '10:00',
        features: [['WIFI'], ['PARKING_PAID'], ['BEDROOM', 'BED_DOUBLE'], ['BOOT_DRYER']],
        headlines: { de: 'Für vier', en: '' },
        questions: [
          { key: 'firstName', required: true },
          { key: 'lastName', required: true },
          { key: 'email', required: true },
        ],
        texts: {
          de: {
            description: '<p><strong>61 m²</strong> mit Balkon.</p>',
            houseRules: 'Nachtruhe ab 22 Uhr.',
          },
          en: { description: '', houseRules: '' },
        },
      },
      {
        id: 21,
        propertyId: 2,
        maxPeople: 2,
        asksChildren: false,
        size: 34,
        bedrooms: 0,
        bathrooms: 0,
        beds: {},
        currency: 'EUR',
        leadDays: 0,
        multiplier: 1,
        tax: null,
        address: { street: '', city: 'Saalbach', region: '', postcode: '', country: 'AT' },
        permit: '',
        checkIn: { from: null, until: '18:00' },
        checkOut: null,
        features: [],
        headlines: { de: '' },
        questions: null,
        texts: { de: { description: '', houseRules: '' } },
      },
    ]);
    expect(days[11]).toEqual([
      { date: '2027-01-01', free: true, price: 150.5, changeover: true, sevenNights: true },
      { date: '2027-01-02', free: false, price: null, changeover: false, sevenNights: true },
      { date: '2027-01-03', free: false, price: null, changeover: false, sevenNights: true },
      { date: '2027-01-04', free: false, price: null, changeover: false, sevenNights: true },
      // Not listed by Beds24, so closed.
      { date: '2027-01-05', free: false, price: null, changeover: false, sevenNights: false },
    ]);
    expect(error).toHaveBeenCalledWith(
      "Property 2: Beds24's booking rules ask for other than the full price: booking closed",
    );
    expect(fetch).toHaveBeenCalledWith(
      'http://beds24.test/v2/inventory/rooms/calendar?startDate=2027-01-01&endDate=2027-01-05&includeNumAvail=true&includePrices=true&includeOverride=true&includeMinStay=true&includeMaxStay=true',
      expect.objectContaining({ headers: { token: 'secret' } }),
    );
  });

  it("reads the stay limits of the day and the rate, and the booking page's blackouts", async () => {
    const closing = structuredClone(properties);
    Object.assign(closing.data[0], {
      bookingRules: {
        ...bookable.bookingRules,
        bookingNearType: 'blackoutPeriod',
        bookingNearTypeDays: 10,
        bookingExceptionalType: 'blackoutPeriod',
        bookingExceptionalTypeStart: '2027-01-02',
        bookingExceptionalTypeEnd: '2027-01-03',
      },
    });
    const range = (from: string, minStay: number, maxStay: number) => ({
      from,
      to: from,
      numAvail: 1,
      minStay,
      maxStay,
      override: 'none',
      price1: 100,
    });
    const limited = {
      ...calendars,
      data: [
        {
          roomId: 11,
          calendar: [
            range('2027-01-01', 5, 28),
            range('2027-01-02', 7, 7),
            range('2027-01-03', 8, 28),
            range('2027-01-04', 3, 5),
          ],
        },
      ],
    };
    answer(200, closing, limited);
    const { rooms, days } = await loadInventory('2027-01-01', '2027-01-04', ['de'], guestFields);
    // The near-term blackout is longer than the rate's lead time; neither closes the booking.
    expect(rooms[0]).toMatchObject({ leadDays: 10, questions: expect.any(Array) });
    expect(days[11].map(({ free, sevenNights }) => [free, sevenNights])).toEqual([
      [true, true],
      [false, true],
      [false, false],
      [true, false],
    ]);
    // A rate whose own limits rule out seven nights allows no week on any day, nor its lead time.
    Object.assign(closing.data[0].roomTypes[0], {
      priceRules: [
        { id: 1, minDaysUntilCheckin: 0, minimumStay: 1, maximumStay: 5 },
        { id: 2, minDaysUntilCheckin: 30, minimumStay: 7, maximumStay: 28 },
        { id: 3 },
      ],
    });
    answer(200, closing, limited);
    expect(
      (await loadInventory('2027-01-01', '2027-01-04', ['de'], guestFields)).rooms[0],
    ).toMatchObject({ leadDays: 30 });
    Object.assign(closing.data[0].roomTypes[0], {
      priceRules: [{ id: 1, minDaysUntilCheckin: 7, minimumStay: 14, maximumStay: 28 }],
    });
    answer(200, closing, limited);
    const { days: none } = await loadInventory('2027-01-01', '2027-01-04', ['de'], guestFields);
    expect(none[11].some(({ sevenNights }) => sevenNights)).toBe(false);
  });

  it('leaves out a room the calendar has and the properties have not', async () => {
    const stray = { ...calendars, data: [...calendars.data, { roomId: 99, calendar: [] }] };
    answer(200, properties, stray);
    const { days } = await loadInventory('2027-01-01', '2027-01-05', ['de'], guestFields);
    expect(Object.keys(days)).toEqual(['11']);
  });

  it('warns of a room that limits adults or children apart from its total, and takes the total', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const strict = structuredClone(properties);
    // Fewer adults and children than the total, and more adults than guests.
    Object.assign(strict.data[0].roomTypes[0], { maxAdult: 3, maxChildren: 2 });
    Object.assign(strict.data[1].roomTypes[0], { maxAdult: 3 });
    answer(200, strict, calendars);
    const { rooms } = await loadInventory('2027-01-01', '2027-01-05', ['de', 'en'], guestFields);
    expect(warn.mock.calls).toEqual([
      ['Room 11 limits adults or children apart from its total: ignored'],
      ['Room 21 limits adults or children apart from its total: ignored'],
    ]);
    expect(rooms.map(({ maxPeople, asksChildren }) => [maxPeople, asksChildren])).toEqual([
      [4, true],
      [2, false],
    ]);
    warn.mockRestore();
  });

  it('asks for the texts in every language', async () => {
    answer(200, properties, calendars);
    await loadInventory('2027-01-01', '2027-01-05', ['de', 'en'], guestFields);
    expect(fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/properties\?.*includeTexts=all&includeLanguages=all/),
      expect.anything(),
    );
  });

  it('fails when Beds24 refuses the token', async () => {
    answer(401, { success: false, type: 'error', code: 401, error: 'Token not valid' });
    await expect(
      loadInventory('2027-01-01', '2027-01-05', ['de', 'en'], guestFields),
    ).rejects.toThrow('Beds24 answered 401');
  });

  it('names the missing address instead of fetching', async () => {
    answer(200, { data: [] });
    vi.stubEnv('BEDS24_URL', undefined);
    await expect(
      loadInventory('2027-01-01', '2027-01-05', ['de', 'en'], guestFields),
    ).rejects.toThrow('BEDS24_URL is not set');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('multiplier', () => {
  it('reads the form Beds24 applies, and no other', () => {
    expect(multiplier('*0.9')).toBe(0.9);
    expect(multiplier('*1.15')).toBe(1.15);
    expect(multiplier('')).toBe(1);
    expect(multiplier(undefined)).toBe(1);
    expect(multiplier('0.9')).toBeNull();
    expect(multiplier('*x')).toBeNull();
  });
});

describe('listingOf', () => {
  const room = {
    id: 11,
    propertyId: 1,
    maxPeople: 4,
    asksChildren: true,
    size: 61,
    bedrooms: 1,
    bathrooms: 0,
    beds: {},
    currency: 'EUR',
    leadDays: 0,
    multiplier: 1,
    tax: null,
    address: {
      street: 'Musterweg 1',
      city: 'Saalbach',
      region: 'Salzburg',
      postcode: '5753',
      country: 'AT',
    },
    permit: '00000-000001',
    checkIn: { from: '16:00', until: null },
    checkOut: '10:00',
    features: [['WIFI']],
    headlines: { de: 'Für vier' },
    questions: [{ key: 'email' as const, required: true }],
    texts: Object.fromEntries(
      ['de', 'en', 'it'].map((code) => [code, { description: code, houseRules: '' }]),
    ),
  };

  it("keeps the page's facts and the site's languages only", () => {
    const listing = listingOf([room], 11, ['de', 'en', 'fr']);
    expect(listing).toEqual({
      maxPeople: 4,
      asksChildren: true,
      size: 61,
      bedrooms: 1,
      bathrooms: 0,
      beds: {},
      address: {
        street: 'Musterweg 1',
        city: 'Saalbach',
        region: 'Salzburg',
        postcode: '5753',
        country: 'AT',
      },
      permit: '00000-000001',
      checkIn: { from: '16:00', until: null },
      checkOut: '10:00',
      features: [['WIFI']],
      texts: { de: room.texts['de'], en: room.texts['en'] },
    });
  });

  it("gives a room's questions, and fails for a room Beds24 does not list", () => {
    expect(questionsOf([room], 11)).toEqual([{ key: 'email', required: true }]);
    expect(() => questionsOf([room], 12)).toThrow('Beds24 has no room 12');
  });

  it('fails for a room Beds24 does not list', () => {
    expect(() => listingOf([room], 12, ['de'])).toThrow('Beds24 has no room 12');
  });
});

// Against the simulator, with the client loaded afresh so that no access token is kept.
describe('the token and the bookings', () => {
  const server = sim().listen(0);
  let client: typeof import('./client');
  const guest = {
    firstName: 'Anna',
    lastName: 'Muster',
    email: 'anna@example.com',
    phone: '+49 30 1234567',
    countrySelect: 'DE',
    custom2: 'Train',
  };
  const charges = [
    { description: 'Stay from 3 to 10 July', qty: 1, amount: 1290 },
    { description: 'Tourist tax', qty: 14, amount: 2.5 },
  ];
  const renewals = () =>
    vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/authentication/token'))
      .length;
  // A week the simulator has free for its second apartment.
  const freeWeek = async () => {
    const { days } = await client.loadInventory(
      '2027-06-05',
      '2027-09-30',
      ['de', 'en'],
      guestFields,
    );
    const list = days[9001012];
    const index = list.findIndex(
      (day, i) =>
        day.changeover &&
        new Date(day.date).getUTCDay() === 6 &&
        list.slice(i, i + 7).every(({ free }) => free),
    );
    const arrival = list[index].date;
    return {
      roomId: 9001012,
      arrival,
      departure: addDays(arrival, 7),
      adults: 2,
      children: 0,
    };
  };
  beforeEach(async () => {
    vi.stubEnv('BEDS24_URL', `http://localhost:${(server.address() as AddressInfo).port}/v2`);
    vi.stubEnv('BEDS24_REFRESH_TOKEN', 'simulator');
    vi.spyOn(globalThis, 'fetch');
    vi.resetModules();
    client = await import('./client');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });
  afterAll(() => server.close());

  it('takes one access token for callers at the same moment, and renews it an hour before it expires', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await Promise.all([
      client.loadInventory('2027-01-01', '2027-01-07', ['de', 'en'], guestFields),
      client.loadInventory('2027-01-01', '2027-01-07', ['de', 'en'], guestFields),
    ]);
    vi.advanceTimersByTime(22 * 36e5);
    await client.loadInventory('2027-01-01', '2027-01-07', ['de', 'en'], guestFields);
    expect(renewals()).toBe(1);
    vi.advanceTimersByTime(36e5 + 1);
    await client.loadInventory('2027-01-01', '2027-01-07', ['de', 'en'], guestFields);
    expect(renewals()).toBe(2);
    // Past the expiry too, as after a night without a page view.
    vi.advanceTimersByTime(2 * 864e5);
    await client.loadInventory('2027-01-01', '2027-01-07', ['de', 'en'], guestFields);
    expect(renewals()).toBe(3);
  });

  it('fails when Beds24 refuses the refresh token, tells the host once, and tries again on the next call', async () => {
    const load = () => client.loadInventory('2027-01-01', '2027-01-07', ['de', 'en'], guestFields);
    // A renewal that works, so that no other test's refusal is still standing.
    await load();
    vi.stubEnv('SMTP_URL', 'smtp://alerts:key@smtp.example.com:587');
    vi.stubEnv('ALERT_TO', 'host@example.com');
    vi.spyOn(Mail.prototype, 'sendMail').mockResolvedValue({} as never);
    const subjects = () =>
      vi.mocked(Mail.prototype.sendMail).mock.calls.map(([mail]) => mail.subject);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.advanceTimersByTime(864e5);
    vi.stubEnv('BEDS24_REFRESH_TOKEN', 'expired');
    await expect(load()).rejects.toThrow('Beds24 answered 401 to the token refresh');
    await expect(load()).rejects.toThrow('401');
    // Beds24 failing or limiting the site says nothing of the token, nor does an unreadable answer.
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(load()).rejects.toThrow('503');
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 429 }));
    await expect(load()).rejects.toThrow('429');
    vi.mocked(fetch).mockResolvedValueOnce(new Response('<html>', { status: 200 }));
    await expect(load()).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve));
    expect(subjects()).toEqual([
      "Beds24 refuses the site's refresh token, answering 401: nothing can be booked until the site has a new one",
    ]);
    vi.stubEnv('BEDS24_REFRESH_TOKEN', 'simulator');
    await expect(load()).resolves.toBeDefined();
    await new Promise((resolve) => setTimeout(resolve));
    expect(subjects()).toHaveLength(2);
    expect(subjects()[1]).toBe("Beds24 takes the site's refresh token again");
  });

  it("books a week with its children's ages, records its payment, confirms and cancels it", async () => {
    const stay = await freeWeek();
    const id = await client.createBooking(stay, [4, 0], 1, guest, 'en', charges);
    expect(id).toEqual(expect.any(Number));
    // The simulator keeps no guest details, so they are read off the request.
    const [, sent] = vi
      .mocked(fetch)
      .mock.calls.find(([url]) => String(url).endsWith('/bookings'))!;
    expect(JSON.parse(String(sent?.body))).toEqual([
      expect.objectContaining({
        numAdult: 2,
        numChild: 0,
        firstName: 'Anna',
        lastName: 'Muster',
        email: 'anna@example.com',
        phone: '+49 30 1234567',
        country2: 'DE',
        custom2: 'Train',
        lang: 'en',
        actions: { checkAvailability: true },
      }),
    ]);
    expect(server.bookings.get(id as number)).toMatchObject({
      roomId: 9001012,
      arrival: stay.arrival,
      departure: stay.departure,
      status: 'new',
      price: 1325,
      invoiceItems: charges.map((charge) => ({ type: 'charge', ...charge })),
      infoItems: [
        { code: 'CHILDREN', text: '4, 0' },
        { code: 'BABIES', text: '1' },
      ],
    });
    await client.recordPayment(id as number, { description: 'Paid by card', amount: 1325 }, 'pi_1');
    expect(server.bookings.get(id as number)).toMatchObject({
      status: 'confirmed',
      invoiceItems: [
        {},
        {},
        { type: 'payment', description: 'Paid by card', qty: 1, amount: 1325 },
      ],
      infoItems: [
        { code: 'CHILDREN', text: '4, 0' },
        { code: 'BABIES', text: '1' },
        { code: 'STRIPE_PAYMENT', text: 'pi_1' },
      ],
      notified: 0,
    });
    await client.sendConfirmation(id as number);
    expect(server.bookings.get(id as number)?.notified).toBe(1);
    await client.cancelBooking(id as number);
    expect(server.bookings.get(id as number)?.status).toBe('cancelled');
  });

  it('names the babies in an item of their own only when there are any', async () => {
    for (const [ages, babies, infoItems] of [
      [
        [1, 0],
        2,
        [
          { code: 'CHILDREN', text: '1, 0' },
          { code: 'BABIES', text: '2' },
        ],
      ],
      [[5], 0, [{ code: 'CHILDREN', text: '5' }]],
    ] as const) {
      const id = await client.createBooking(
        await freeWeek(),
        [...ages],
        babies,
        guest,
        'en',
        charges,
      );
      expect(server.bookings.get(id as number)?.infoItems).toEqual(infoItems);
    }
  });

  it("reads Beds24's price for a stay it offers, and none for one it does not", async () => {
    const stay = await freeWeek();
    const price = await client.offerPrice(stay);
    expect(price).toBeGreaterThan(0);
    expect(await client.offerPrice({ ...stay, adults: 9 })).toBeNull();
    expect(await client.offerPrice({ ...stay, departure: addDays(stay.arrival, 3) })).toBeNull();
  });

  it('answers that a week is taken when Beds24 holds it already', async () => {
    const stay = await freeWeek();
    await client.createBooking(stay, [], 0, guest, 'en', charges);
    expect(await client.createBooking(stay, [], 0, guest, 'en', charges)).toBe('taken');
  });

  it('fails for a booking Beds24 does not have, naming only the booking', async () => {
    await expect(
      client.recordPayment(1, { description: 'Paid by card', amount: 1 }, 'pi_1'),
    ).rejects.toThrow(/^Beds24 refused the payment of booking 1$/);
    await expect(client.cancelBooking(1)).rejects.toThrow(
      /^Beds24 refused the cancellation of booking 1$/,
    );
  });

  it('drops an access token Beds24 refuses, so that the next call renews it', async () => {
    await client.loadInventory('2027-01-01', '2027-01-07', ['de', 'en'], guestFields);
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 401 }));
    await expect(
      client.loadInventory('2027-01-01', '2027-01-07', ['de', 'en'], guestFields),
    ).rejects.toThrow('401');
    await client.loadInventory('2027-01-01', '2027-01-07', ['de', 'en'], guestFields);
    expect(renewals()).toBe(2);
  });

  it('keeps a renewed token when a late answer refuses the one before it', async () => {
    await client.loadInventory('2027-01-01', '2027-01-07', ['de', 'en'], guestFields);
    let answer: ((response: Response) => void) | undefined;
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const slow = client.cancelBooking(1).catch(() => undefined);
    await vi.waitFor(() => expect(answer).toBeDefined());
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 401 }));
    await expect(client.cancelBooking(1)).rejects.toThrow('401');
    await client.loadInventory('2027-01-01', '2027-01-07', ['de', 'en'], guestFields);
    answer!(new Response('{}', { status: 401 }));
    await slow;
    await client.loadInventory('2027-01-01', '2027-01-07', ['de', 'en'], guestFields);
    expect(renewals()).toBe(2);
  });

  // With a token in hand, so that the booking itself is what fails.
  describe('when a booking call fails', () => {
    const stay = {
      roomId: 9001012,
      arrival: '2027-07-03',
      departure: '2027-07-10',
      adults: 2,
      children: 0,
    };
    const fails = async (reason: string) => {
      const logs = ['log', 'info', 'warn', 'error'].map((level) =>
        vi.spyOn(console, level as 'log').mockImplementation(() => undefined),
      );
      const error = await client.createBooking(stay, [], 0, guest, 'en', charges).then(
        () => undefined,
        (error: Error) => error.message,
      );
      expect(error).toBe(`Beds24 ${reason}`);
      for (const log of logs) expect(log).not.toHaveBeenCalled();
    };
    beforeEach(() => client.loadInventory('2027-01-01', '2027-01-07', ['de', 'en'], guestFields));

    it('names only the room when Beds24 is unreachable', async () => {
      vi.stubEnv('BEDS24_URL', 'http://localhost:9/v2');
      await fails('did not answer a booking of room 9001012');
    });

    it('repeats nothing of a broken answer', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response('[{"success":true,"new":{"id":7,"email":"anna@example.com"', { status: 201 }),
      );
      await fails('answered a booking of room 9001012 unreadably');
    });

    it('takes a booking saved with a warning by its ID', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        Response.json(
          [
            {
              success: false,
              new: { id: 7 },
              warnings: [{ field: 'country2', message: 'invalid value' }],
            },
          ],
          { status: 201 },
        ),
      );
      expect(await client.createBooking(stay, [], 0, guest, 'en', charges)).toBe(7);
    });

    it('takes a success without a booking ID for a failure, not for a taken week', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(Response.json([{ success: true }], { status: 201 }));
      await fails('refused a booking of room 9001012');
    });
  });
});
