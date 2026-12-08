import { alertState } from '../alerts';
import { addDays } from '../app/texts';
import { told } from './cache';
import { readQuestions, type BookingSetup, type GuestField, type Question } from './questions';
import { richText } from './rich-text';

// What the site reads of Beds24. Each room is its own room type: one unit per room type is
// assumed, the hotel case of several units of one type is not supported.
export interface Room extends Listing {
  id: number;
  propertyId: number;
  currency: string;
  // The earliest arrival is this many days after today.
  leadDays: number;
  // The property's booking page multiplier; null when it cannot be read, and then no price.
  multiplier: number | null;
  tax: Tax | null;
  // Per Beds24 language code, empty where nothing is written.
  headlines: Record<string, string>;
  // What the booking form asks, in its order; null where the property takes no booking here.
  questions: Question[] | null;
}

// What a room's page shows of it.
export interface Listing {
  // Any of them adults: the site supports a room by its total alone (findings, Guests).
  maxPeople: number;
  // Beds24 asks for children; where it does not ("Don't Ask" or "None"), they count as adults.
  asksChildren: boolean;
  size: number;
  bedrooms: number;
  bathrooms: number;
  // The beds by kind, the code without its BED_: { DOUBLE: 2, SOFA: 1 }.
  beds: Record<string, number>;
  // The property's postal address; a part Beds24 leaves empty is empty.
  address: { street: string; city: string; region: string; postcode: string; country: string };
  // The property's registration number, empty where none is set.
  permit: string;
  // HH:MM, midnight as 24:00; null where the property sets none.
  checkIn: { from: string | null; until: string | null };
  checkOut: string | null;
  // The property's codes, each a group of its own, then the room's groups in their order.
  features: string[][];
  // Per Beds24 language code, such as de, empty where nothing is written; rich text sanitised.
  texts: Record<string, { description: string; houseRules: string }>;
}

// The tourist tax per adult, per night or once per stay.
export interface Tax {
  amount: number;
  per: 'night' | 'stay';
}

// One calendar day of a room. A day Beds24 does not list is closed and unpriced.
export interface Day {
  date: string;
  // Neither taken nor closed by a blackout of Beds24's booking page.
  free: boolean;
  price: number | null;
  // Arrival and departure are allowed on this day.
  changeover: boolean;
  // The minimum and maximum stay, the day's and the rate's, allow a week arriving on this day.
  sevenNights: boolean;
}

export interface Inventory {
  rooms: Room[];
  // Per room ID, every day from the first to the last day asked for.
  days: Record<number, Day[]>;
}

type Texts<K extends string> = ({ language: string } & Record<K, string>)[];

// A price rule; an unused one is a bare ID.
interface Rate {
  id: number;
  minDaysUntilCheckin?: number;
  minimumStay?: number;
  maximumStay?: number;
}

interface Properties {
  data: (Omit<BookingSetup, 'texts'> & {
    id: number;
    currency: string;
    address: string;
    city: string;
    state: string;
    postcode: string;
    country: string;
    checkInStart: string;
    checkInEnd: string;
    checkOutEnd: string;
    permit: string;
    featureCodes: string[][];
    // Missing when the property has no text at all.
    texts?: Texts<'houseRules' | `customQuestion${number}`>;
    bookingPageMultiplier?: string;
    upsellItems?: { type: string; amount: number; per: string; period: string }[];
    roomTypes: {
      id: number;
      maxPeople: number;
      // null is "Use Guests" (as many as maxPeople); children null is "Don't Ask", 0 "None".
      maxAdult: number | null;
      maxChildren: number | null;
      roomSize: number;
      featureCodes: string[][];
      texts: Texts<'contentHeadline' | 'roomDescription'>;
      priceRules?: Rate[];
    }[];
  })[];
}

interface Calendars {
  data: {
    roomId: number;
    calendar: {
      from: string;
      to: string;
      numAvail?: number;
      minStay?: number;
      maxStay?: number;
      override?: string;
      price1?: number;
    }[];
  }[];
}

const day = 864e5;
// The rates that allow a stay of seven nights; unused rates come back as bare IDs. A room with no
// rate at all allows any.
const weekly = (rates: Rate[]) => {
  const used = rates.filter((rate) => Object.keys(rate).length > 1);
  const allowing = used.filter(
    ({ minimumStay = 0, maximumStay = 7 }) => minimumStay <= 7 && maximumStay >= 7,
  );
  return used.length ? allowing : [{ id: 0 }];
};
// The booking type that closes Beds24's booking page, near the arrival or in a period.
const blackout = 'blackoutPeriod';

// Written "*0.9"; a bare "0.9" is returned by Beds24 but applied nowhere, so it is not read.
export const multiplier = (value = '') =>
  value === '' ? 1 : /^\*\d+(\.\d+)?$/.test(value) ? Number(value.slice(1)) : null;

const base = () => {
  const url = process.env['BEDS24_URL'];
  if (!url) throw new Error('BEDS24_URL is not set: the address of Beds24 or the simulator');
  return url;
};

let access: { token: string; until: number } | undefined;
let renewing: Promise<string> | undefined;
// A 24-hour access token from the refresh token, renewed when less than an hour is left.
const token = async () => {
  if (access && access.until - Date.now() > 36e5) return access.token;
  return (renewing ??= fetch(`${base()}/authentication/token`, {
    headers: { refreshToken: process.env['BEDS24_REFRESH_TOKEN'] ?? '' },
    signal: AbortSignal.timeout(5000),
  })
    .then(async (response) => {
      const refused =
        "Beds24 refuses the site's refresh token, answering 401: nothing can be booked " +
        'until the site has a new one';
      const renewed = "Beds24 takes the site's refresh token again";
      // Only a wrong refresh token answers 401; another failure is no news of it.
      if (response.status === 401) {
        alertState('token', refused, renewed);
        throw told(new Error('Beds24 answered 401 to the token refresh'));
      }
      if (!response.ok) throw new Error(`Beds24 answered ${response.status} to the token refresh`);
      const answer = (await response.json()) as { token: string; expiresIn: number };
      access = { token: answer.token, until: Date.now() + answer.expiresIn * 1000 };
      alertState('token', null, renewed);
      return answer.token;
    })
    .finally(() => (renewing = undefined)));
};

// A refused token is dropped, unless a renewal has replaced it meanwhile.
const refused = (sent: string, response: Response) => {
  if (response.status === 401 && access?.token === sent) access = undefined;
};

const get = async <T>(path: string): Promise<T> => {
  const sent = await token();
  const response = await fetch(`${base()}${path}`, {
    headers: { token: sent },
    signal: AbortSignal.timeout(5000),
  });
  refused(sent, response);
  // Without the query, which may name a guest's stay.
  if (!response.ok) throw new Error(`Beds24 answered ${response.status} to ${path.split('?')[0]}`);
  return response.json();
};

// A property's rooms as the site knows them. The booking form's questions are checked in the
// site's languages and against the guest fields its texts word.
function roomsOf(
  property: Properties['data'][number],
  languages: string[],
  worded: readonly GuestField[],
  first: string,
): Room[] {
  const tax = property.upsellItems?.find(
    (item) =>
      ['obligatory', 'obligatoryTax'].includes(item.type) &&
      item.per === 'adult' &&
      ['daily', 'oneTime'].includes(item.period),
  );
  const questions = readQuestions(property, languages, worded, first);
  const { bookingNearType, bookingNearTypeDays } = property.bookingRules;
  const near = bookingNearType === blackout ? (bookingNearTypeDays ?? 0) : 0;
  return property.roomTypes.map((room) => {
    const { maxPeople, maxAdult, maxChildren } = room;
    if ((maxAdult ?? maxPeople) !== maxPeople || (maxChildren && maxChildren < maxPeople - 1))
      console.warn(`Room ${room.id} limits adults or children apart from its total: ignored`);
    // Of the rates that allow a week, the one that allows the soonest arrival counts.
    const leads = weekly(room.priceRules ?? []).map((rate) => rate.minDaysUntilCheckin ?? 0);
    return {
      id: room.id,
      propertyId: property.id,
      maxPeople,
      asksChildren: !!maxChildren,
      size: room.roomSize,
      bedrooms: room.featureCodes.filter(([code]) => code === 'BEDROOM').length,
      bathrooms: room.featureCodes.filter(([code]) => code === 'BATHROOM').length,
      beds: beds(room.featureCodes.flat()),
      currency: property.currency,
      leadDays: Math.max(leads.length ? Math.min(...leads) : 0, near),
      multiplier: multiplier(property.bookingPageMultiplier),
      tax: tax ? { amount: tax.amount, per: tax.period === 'daily' ? 'night' : 'stay' } : null,
      address: {
        street: property.address,
        city: property.city,
        region: property.state,
        postcode: property.postcode,
        country: property.country,
      },
      permit: property.permit.trim(),
      checkIn: { from: property.checkInStart || null, until: property.checkInEnd || null },
      checkOut: property.checkOutEnd || null,
      features: [...property.featureCodes, ...room.featureCodes],
      headlines: Object.fromEntries(
        room.texts.map((text) => [text.language, text.contentHeadline.trim()]),
      ),
      questions,
      texts: Object.fromEntries(
        room.texts.map((text) => [
          text.language,
          {
            description: richText(text.roomDescription),
            houseRules:
              property.texts
                ?.find(({ language }) => language === text.language)
                ?.houseRules.trim() ?? '',
          },
        ]),
      ),
    };
  });
}

// Each room's days from the first to the last; a room the calendar has and the properties have not
// is left out.
function daysOf(properties: Properties, calendars: Calendars, first: string, last: string) {
  // Per room: its rate allows a week, and the nights an exceptional blackout closes.
  const rules = new Map(
    properties.data.flatMap(({ bookingRules: rules, roomTypes }) =>
      roomTypes.map((room) => {
        const closed = (date: string) =>
          rules.bookingExceptionalType === blackout &&
          (rules.bookingExceptionalTypeStart ?? '') <= date &&
          date <= (rules.bookingExceptionalTypeEnd ?? '');
        return [room.id, { week: weekly(room.priceRules ?? []).length > 0, closed }] as const;
      }),
    ),
  );
  const count = (Date.parse(last) - Date.parse(first)) / day + 1;
  return Object.fromEntries(
    calendars.data.flatMap(({ roomId, calendar }) => {
      if (!rules.has(roomId)) return [];
      const list: Day[] = Array.from({ length: count }, (_, i) => ({
        date: addDays(first, i),
        free: false,
        price: null,
        changeover: false,
        sevenNights: false,
      }));
      const { week, closed } = rules.get(roomId)!;
      for (const range of calendar)
        for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
          const index = (Date.parse(date) - Date.parse(first)) / day;
          if (index < 0 || index >= count) continue;
          list[index] = {
            date,
            free: range.numAvail === 1 && !closed(date),
            price: range.price1 || null,
            changeover: range.override === 'none',
            sevenNights: week && (range.minStay ?? 0) <= 7 && (range.maxStay ?? 7) >= 7,
          };
        }
      return [[roomId, list]];
    }),
  );
}

// The rooms of every property and their calendars from the first to the last day: two calls.
// Each property's booking questions are checked on every load.
export const loadInventory = async (
  first: string,
  last: string,
  languages: string[],
  worded: readonly GuestField[],
): Promise<Inventory> => {
  const [properties, calendars] = await Promise.all([
    get<Properties>(
      '/properties?includeAllRooms=true&includePriceRules=true&includeUpsellItems=true' +
        '&includeTexts=all&includeLanguages=all',
    ),
    get<Calendars>(
      `/inventory/rooms/calendar?startDate=${first}&endDate=${last}` +
        '&includeNumAvail=true&includePrices=true&includeOverride=true' +
        '&includeMinStay=true&includeMaxStay=true',
    ),
  ]);
  return {
    rooms: properties.data.flatMap((property) => roomsOf(property, languages, worded, first)),
    days: daysOf(properties, calendars, first, last),
  };
};

const beds = (codes: string[]) => {
  const kinds: Record<string, number> = {};
  for (const code of codes)
    if (code.startsWith('BED_')) kinds[code.slice(4)] = (kinds[code.slice(4)] ?? 0) + 1;
  return kinds;
};

// A room's listing for its page, with the texts of the site's languages only.
export function listingOf(rooms: Room[], id: number, languages: string[]): Listing {
  const room = rooms.find((one) => one.id === id);
  if (!room) throw new Error(`Beds24 has no room ${id}`);
  const { maxPeople, asksChildren, size, bedrooms, bathrooms, beds, address, permit } = room;
  const { checkIn, checkOut, features, texts } = room;
  return {
    maxPeople,
    asksChildren,
    size,
    bedrooms,
    bathrooms,
    beds,
    address,
    permit,
    checkIn,
    checkOut,
    features,
    texts: Object.fromEntries(
      languages.flatMap((code) => (texts[code] ? [[code, texts[code]]] : [])),
    ),
  };
}

// What a room's booking form asks, or null where its property takes no booking on the site.
export function questionsOf(rooms: Room[], id: number): Question[] | null {
  const room = rooms.find((one) => one.id === id);
  if (!room) throw new Error(`Beds24 has no room ${id}`);
  return room.questions;
}

export interface Stay {
  roomId: number;
  arrival: string;
  departure: string;
  adults: number;
  children: number;
}

// The guest's answers by question key, as Beds24 keeps them: a choice its text, a ticked box "1".
export type Answers = Partial<Record<GuestField | `custom${number}`, string>>;

// Beds24's name of an answer's field where it is not the question's key.
const fieldNames: Partial<Record<GuestField, string>> = {
  countrySelect: 'country2',
  countryText: 'country',
};

// An invoice line, worded for the guest: Beds24's confirmation lists it as it is.
export interface Charge {
  description: string;
  qty: number;
  amount: number;
}

interface Answer {
  success: boolean;
  new?: { id: number };
  errors?: { field?: string }[];
}

// Beds24's answer, or a broken piece of it, can repeat the guest's details, so an error names
// only the call and its room or booking.
const post = async (booking: object, what: string) => {
  const sent = await token();
  const response = await fetch(`${base()}/bookings`, {
    method: 'POST',
    headers: { token: sent, 'Content-Type': 'application/json' },
    body: JSON.stringify([booking]),
    signal: AbortSignal.timeout(5000),
  }).catch(() => {
    throw new Error(`Beds24 did not answer ${what}`);
  });
  refused(sent, response);
  if (!response.ok) throw new Error(`Beds24 answered ${response.status} to ${what}`);
  const answer = await response.json().then(
    ([first]: Answer[]) => first,
    () => undefined,
  );
  if (!answer) throw new Error(`Beds24 answered ${what} unreadably`);
  return answer;
};

const change = async (booking: object, what: string) => {
  if (!(await post(booking, what)).success) throw new Error(`Beds24 refused ${what}`);
};

const cents = (amount: number) => Math.round(amount * 100) / 100;

// The price Beds24 offers for the stay, or null where it offers none.
export const offerPrice = async ({ roomId, arrival, departure, adults, children }: Stay) => {
  const { data } = await get<{ data: { roomId: number; offers?: { price: number }[] }[] }>(
    `/inventory/rooms/offers?roomId=${roomId}&arrival=${arrival}&departure=${departure}` +
      `&numAdults=${adults}&numChildren=${children}`,
  );
  return data.find((room) => room.roomId === roomId)?.offers?.[0]?.price ?? null;
};

// Holds the stay as a new booking, priced by its charges, unless Beds24 has it taken. Beds24's
// confirmation is in the language given, a Beds24 code such as de. Beds24 has no age: the
// children's, babies' included, are an info item for the host. A baby adds one with the babies'
// count, as Beds24's auto actions test whether an item is there, not what it says.
export const createBooking = async (
  { roomId, arrival, departure, adults, children }: Stay,
  ages: number[],
  babies: number,
  answers: Answers,
  language: string,
  charges: Charge[],
): Promise<number | 'taken'> => {
  const what = `a booking of room ${roomId}`;
  const answer = await post(
    {
      roomId,
      status: 'new',
      arrival,
      departure,
      numAdult: adults,
      numChild: children,
      ...Object.fromEntries(
        Object.entries(answers).map(([key, value]) => [
          fieldNames[key as GuestField] ?? key,
          value,
        ]),
      ),
      lang: language,
      price: cents(charges.reduce((sum, { qty, amount }) => sum + qty * amount, 0)),
      invoiceItems: charges.map((charge) => ({ type: 'charge', ...charge })),
      ...(ages.length && {
        infoItems: [
          { code: 'CHILDREN', text: ages.join(', ') },
          ...(babies ? [{ code: 'BABIES', text: String(babies) }] : []),
        ],
      }),
      actions: { checkAvailability: true },
    },
    what,
  );
  // A booking saved with a warning, such as on its country, answers no success but holds the week.
  if (answer.new?.id) return answer.new.id;
  if (answer.errors?.some(({ field }) => field === 'no availability')) return 'taken';
  throw new Error(`Beds24 refused ${what}`);
};

// The payment as a line of its own, with Stripe's ID beside it where the guest does not see it.
export const recordPayment = (id: number, charge: Omit<Charge, 'qty'>, paymentId: string) =>
  change(
    {
      id,
      status: 'confirmed',
      invoiceItems: [{ type: 'payment', qty: 1, ...charge }],
      infoItems: [{ code: 'STRIPE_PAYMENT', text: paymentId }],
    },
    `the payment of booking ${id}`,
  );

// Beds24's confirmation e-mail, in the booking's language.
export const sendConfirmation = (id: number) =>
  change({ id, actions: { notifyGuest: true } }, `the confirmation of booking ${id}`);

export const cancelBooking = (id: number) =>
  change({ id, status: 'cancelled' }, `the cancellation of booking ${id}`);
