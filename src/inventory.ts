import { dayOf, seasonState, starts } from './app/season';
import { addDays } from './app/texts';
import { cached } from './beds24/cache';
import { loadInventory } from './beds24/client';
import { guestFields } from './beds24/questions';
import { freeWeeks, type Period } from './beds24/weeks';
import site from './content/generated/site';
import { loadTexts } from './content/generated/texts';
import { processWide } from './process-wide';

const minute = 60_000;
export const languages = site.languages.map(({ code }) => code);
// The guest fields the texts word in every language; the form can ask no other.
const worded = Promise.all(languages.map((code) => loadTexts[code]())).then((all) =>
  guestFields.filter((field) => all.every((texts) => texts.book.fields[field])),
);
// What the pages and the booking step read of Beds24, on the server only. Two calls cost about 3
// of Beds24's 100 credits per 5 minutes. The last good answer is served for a day while Beds24
// cannot be reached, which is asked again a minute after a failure at the soonest.
const load = () =>
  cached(
    async () => {
      const today = dayOf(new Date());
      // A year of arrivals, and the week after the last one.
      return loadInventory(today, addDays(today, 372), languages, await worded);
    },
    2 * minute,
    24 * 60 * minute,
    minute,
  );
// One for the process, so the booking step's renewal reaches the pages.
export const inventory = processWide('inventory', load);

// The two dated seasons, or a year from today for a site with a single season.
const periods = (now: Date): Period[] => {
  const { season, shown } = seasonState(starts, '', null, now);
  const today = dayOf(now);
  return shown.length
    ? shown.map(({ name, years, start, end }) => ({ name, years, start, end }))
    : [{ name: season, years: null, start: today, end: addDays(today, 364) }];
};

// The weeks the calendar shows, of every apartment or of one; the booking step takes no other.
export const shownWeeks = async (slug?: string) => {
  const now = new Date();
  return freeWeeks(await inventory(), site.apartments, periods(now), dayOf(now), languages, slug);
};
