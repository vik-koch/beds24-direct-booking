import type { Held } from './bookings.ts';
import { properties, type Property, type Room } from './data.ts';

type Level = 'off' | keyof Room['prices'];

// Each period starts on the first Saturday on or after its day of the year.
const periods: [month: number, day: number, level: Level][] = [
  [1, 5, 'winter'],
  [2, 1, 'peak'],
  [3, 1, 'winter'],
  [4, 12, 'off'],
  [5, 25, 'summer'],
  [10, 12, 'off'],
  [12, 1, 'winter'],
  [12, 20, 'peak'],
];

const day = 86_400_000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const saturdayOnOrAfter = (time: number) => time + ((6 - new Date(time).getUTCDay()) % 7) * day;
const saturdayOnOrBefore = (time: number) => time - ((new Date(time).getUTCDay() + 1) % 7) * day;

const period = (time: number) => {
  const year = new Date(time).getUTCFullYear();
  return [year - 1, year]
    .flatMap((y) =>
      periods.map(([month, date, level]) => ({
        start: saturdayOnOrAfter(Date.UTC(y, month - 1, date)),
        level,
      })),
    )
    .filter(({ start }) => start <= time)
    .at(-1)!;
};

// Where two priced periods meet, the arrival day keeps the old price, as on the wire.
const level = (time: number): Level => {
  const now = period(time);
  const before = period(time - day).level;
  return now.start === time && now.level !== 'off' && before !== 'off' ? before : now.level;
};

// The first eight weeks priced every night from each of these days are taken in every room, as
// when a season's first weeks are all gone.
const takenWeeks = (process.env['SIM_TAKEN_FROM'] ?? '')
  .split(',')
  .filter(Boolean)
  .flatMap((from) => {
    const weeks: number[] = [];
    for (let week = saturdayOnOrAfter(Date.parse(from)); weeks.length < 8; week += 7 * day)
      if (Array.from({ length: 7 }, (_, n) => level(week + n * day)).every((l) => l !== 'off'))
        weeks.push(week);
    return weeks;
  });

export const taken = (room: Room, time: number) => {
  const week = saturdayOnOrBefore(time);
  if (takenWeeks.includes(week)) return true;
  const season = period(week).level;
  if (room.bookedOutInWinter && (season === 'winter' || season === 'peak')) return true;
  const draw = ((Math.imul(room.id ^ (week / day), 0x9e3779b1) >>> 8) % 100) + 1;
  const whole = season === 'peak' ? 60 : 30;
  const night = (time - week) / day;
  return draw <= whole || (draw <= whole + 8 && night >= 2 && night <= 4);
};

// The first and last night of the property's own week, this year's until it has passed.
export const ownWeek = ({ ownWeek: on }: Property, now = Date.now()) => {
  if (!on) return null;
  const year = new Date(now).getUTCFullYear();
  const start = [year, year + 1]
    .map((y) => saturdayOnOrAfter(Date.UTC(y, on.month - 1, on.day)))
    .find((time) => time + 7 * day > now)!;
  return { first: iso(start), last: iso(start + 6 * day) };
};

// Nights after this day have no price yet, as when an owner has not opened a season.
const pricesUntil = process.env['SIM_PRICES_UNTIL'];

export const nightPrice = (room: Room, time: number) => {
  const price = pricesUntil && iso(time) > pricesUntil ? 'off' : level(time);
  return price === 'off' ? undefined : room.prices[price];
};

const dayOf = (room: Room, time: number, has: (name: string) => boolean, held: Held) => {
  const price1 = nightPrice(room, time);
  return {
    ...(has('includeNumAvail') && {
      numAvail: taken(room, time) || held(room.id, iso(time)) ? 0 : 1,
    }),
    ...(has('includeMinStay') && { minStay: 7 }),
    ...(has('includeMaxStay') && { maxStay: 7 }),
    ...(has('includeOverride') && {
      override: new Date(time).getUTCDay() === 6 ? 'none' : 'noCheckInOrCheckOut',
    }),
    ...(has('includeMultiplier') && { multiplier: 1 }),
    ...(has('includePrices') && price1 && { price1 }),
  };
};

export const roomCalendars = (query: URLSearchParams, held: Held) => {
  const has = (name: string) => query.has(name) && query.get(name) !== 'false';
  const start = Date.parse(query.get('startDate') ?? '');
  const end = Date.parse(query.get('endDate') ?? '');
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  const propertyIds = query.getAll('propertyId').map(Number);
  const roomIds = query.getAll('roomId').map(Number);
  return properties
    .filter((property) => !propertyIds.length || propertyIds.includes(property.id))
    .flatMap((property) =>
      property.rooms
        .filter((room) => !roomIds.length || roomIds.includes(room.id))
        .map((room) => {
          const calendar: ({ from: string; to: string } & ReturnType<typeof dayOf>)[] = [];
          let last = '';
          for (let time = start; time <= end; time += day) {
            const values = dayOf(room, time, has, held);
            const key = JSON.stringify(values);
            if (key === last && key !== '{}') calendar.at(-1)!.to = iso(time);
            else if (key !== '{}') calendar.push({ from: iso(time), to: iso(time), ...values });
            last = key;
          }
          return { roomId: room.id, propertyId: property.id, name: room.name, calendar };
        }),
    );
};
