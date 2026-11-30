import { dayOf } from './app/season';
import { cached } from './beds24/cache';
import { addDays, loadInventory } from './beds24/client';
import { guestFields } from './beds24/questions';
import site from './content/generated/site';
import { loadTexts } from './content/generated/texts';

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
// Express's bundle and Angular's each carry this module, so both take the one cache the first
// made: the booking step's renewal then reaches the pages.
const shared = globalThis as Record<symbol, ReturnType<typeof load> | undefined>;
export const inventory = (shared[Symbol.for('inventory')] ??= load());
