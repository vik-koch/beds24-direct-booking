import { alertState } from '../alerts';
import { addDays } from '../app/texts';
import type { SeasonName } from '../content/names';
import { type Day, type Inventory, type Listing, type Room, type Tax } from './client';

// How many guests a room takes.
export type Capacity = Pick<Listing, 'maxPeople' | 'asksChildren'>;

// A week Beds24 offers: price is null when it is taken.
export interface Week {
  arrival: string;
  departure: string;
  price: number | null;
}

// One dated season, or the whole year of a site with one season (then without years).
export interface Period {
  name: SeasonName;
  years: string | null;
  start: string;
  end: string;
}

// notOpen: no week has prices yet; full: no week is free.
type State = 'open' | 'notOpen' | 'full';

// What the free-weeks list shows: per season one row per week, one price per apartment.
export interface FreeWeeks {
  apartments: {
    slug: string;
    name: string;
    guests: number;
    size: number;
    bedrooms: number;
    tax: Tax | null;
    // Per Beds24 language code of the site, empty where nothing is written.
    headline: Record<string, string>;
    // Its property's settings in Beds24 let the site book it.
    bookable: boolean;
  }[];
  // Per slug, of every listed apartment, also where the weeks are of one apartment alone.
  capacities: Record<string, Capacity>;
  currency: string;
  // Shown once beside the prices, so only when every apartment has the same; each apartment
  // also carries its own.
  tax: Tax | null;
  seasons: {
    name: SeasonName;
    years: string | null;
    // Its first and last day: a week arriving in between belongs to it, also one no longer offered.
    start: string;
    end: string;
    state: State;
    // Per apartment, from its own weeks, as its page's panel counts it.
    states: State[];
    weeks: { arrival: string; departure: string; prices: (number | null)[] }[];
  }[];
}

// The weeks the calendar shows from the earliest day on: both ends allow a changeover and all
// seven nights have a price. Beds24 lets none arrive where the stay limits rule out seven nights;
// one with a changeover day inside is not offered either, as the grid cannot show overlapping
// weeks.
const weeksOf = (days: Day[], earliest: string) =>
  days.flatMap((first, i) => {
    const nights = days.slice(i, i + 7);
    const last = days[i + 7];
    if (first.date < earliest || !last || !first.changeover || !last.changeover) return [];
    if (nights.some((night) => night.price === null)) return [];
    const refused = !first.sevenNights || nights.slice(1).some((night) => night.changeover);
    return [{ nights, departure: last.date, refused }];
  });

// The weeks of one room that arrive on or after the earliest day. A week is free when all seven
// nights are.
export function offeredWeeks(room: Room, days: Day[], earliest: string): Week[] {
  if (room.multiplier === null) return [];
  return weeksOf(days, earliest).flatMap(({ nights, departure, refused }) => {
    if (refused) return [];
    const sum = nights.reduce((total, night) => total + night.price!, 0);
    const price = nights.every((night) => night.free)
      ? Math.round(sum * room.multiplier! * 100) / 100
      : null;
    return [{ arrival: nights[0].date, departure, price }];
  });
}

// The arrivals of the priced weeks the site does not offer, and the priced changeover days with no
// changeover a week before or after, as where they are five days apart, whatever the prices around;
// consecutive days as a range.
export function refusedWeeks(days: Day[], earliest: string): string {
  const dates = [
    ...weeksOf(days, earliest)
      .filter((week) => week.refused)
      .map((week) => week.nights[0].date),
    ...days.flatMap((day, i) =>
      day.date >= earliest &&
      day.changeover &&
      day.price !== null &&
      !days[i - 7]?.changeover &&
      !days[i + 7]?.changeover
        ? [day.date]
        : [],
    ),
  ].sort();
  const runs: string[][] = [];
  for (const date of new Set(dates)) {
    const run = runs.at(-1);
    if (run && addDays(run.at(-1)!, 1) === date) run.push(date);
    else runs.push([date]);
  }
  return runs.map((run) => (run.length > 1 ? `${run[0]} to ${run.at(-1)}` : run[0])).join(', ');
}

// The apartments the content lists, in its order, with their weeks per period; with a slug,
// that apartment's alone.
export function freeWeeks(
  inventory: Inventory,
  apartments: { slug: string; roomId: number; name: string }[],
  periods: Period[],
  today: string,
  languages: string[],
  only?: string,
): FreeWeeks {
  const all = apartments.flatMap((apartment) => {
    const room = inventory.rooms.find((one) => one.id === apartment.roomId);
    const what = `room ${apartment.roomId} for ${apartment.slug}`;
    alertState(
      `room ${apartment.slug}`,
      room ? null : `Beds24 has no ${what}: the site offers none of its weeks`,
      `Beds24 has ${what} again`,
    );
    return room ? [{ apartment, room }] : [];
  });
  const listed = all.filter(({ apartment }) => !only || apartment.slug === only);
  if (!listed.length) throw new Error('Beds24 has none of the rooms the content lists');
  for (const { apartment, room } of listed) {
    const what = `The booking page multiplier of ${apartment.slug} in Beds24`;
    alertState(
      `multiplier ${apartment.slug}`,
      room.multiplier === null ? `${what} is unreadable: its page shows no prices` : null,
      `${what} is read again`,
    );
    const refused = refusedWeeks(inventory.days[room.id] ?? [], today);
    alertState(
      `weeks ${apartment.slug}`,
      refused
        ? `Beds24 opens ${apartment.slug} other than by the week, arriving ${refused}: ` +
            'the site offers none of these weeks'
        : null,
      `Beds24 opens ${apartment.slug} by the week again`,
    );
  }
  const weeks = listed.map(({ room }) =>
    offeredWeeks(room, inventory.days[room.id] ?? [], addDays(today, room.leadDays)),
  );
  const taxes = new Set(listed.map(({ room }) => JSON.stringify(room.tax)));
  return {
    apartments: listed.map(({ apartment, room }) => ({
      slug: apartment.slug,
      name: apartment.name,
      guests: room.maxPeople,
      size: room.size,
      bedrooms: room.bedrooms,
      tax: room.tax,
      headline: Object.fromEntries(languages.map((code) => [code, room.headlines[code] ?? ''])),
      bookable: room.questions !== null,
    })),
    capacities: Object.fromEntries(
      all.map(({ apartment, room: { maxPeople, asksChildren } }) => [
        apartment.slug,
        { maxPeople, asksChildren },
      ]),
    ),
    currency: listed[0].room.currency,
    tax: taxes.size === 1 ? listed[0].room.tax : null,
    seasons: periods.map(({ name, years, start, end }) => {
      const arrivals = [...new Set(weeks.flat().map((week) => week.arrival))]
        .filter((arrival) => arrival >= start && arrival <= end)
        .sort();
      const rows = arrivals.map((arrival) => {
        const offered = weeks.map((list) => list.find((week) => week.arrival === arrival));
        return {
          arrival,
          departure: addDays(arrival, 7),
          prices: offered.map((week) => week?.price ?? null),
        };
      });
      // Unpriced weeks are not open yet; a season that has begun is full instead.
      const stateOf = (prices: (number | null)[], offered: number): State =>
        prices.some((price) => price !== null)
          ? 'open'
          : offered || start <= today
            ? 'full'
            : 'notOpen';
      const state = stateOf(
        rows.flatMap((row) => row.prices),
        rows.length,
      );
      const states = weeks.map((list) => {
        const own = list.filter((week) => week.arrival >= start && week.arrival <= end);
        return stateOf(
          own.map((week) => week.price),
          own.length,
        );
      });
      return { name, years, start, end, state, states, weeks: state === 'open' ? rows : [] };
    }),
  };
}
