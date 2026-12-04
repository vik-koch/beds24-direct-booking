import { ApplicationConfig, mergeApplicationConfig } from '@angular/core';
import { provideServerRendering, withRoutes } from '@angular/ssr';
import { listingOf, questionsOf } from '../beds24/client';
import { freeWeeks, type Period } from '../beds24/weeks';
import { confirm } from '../confirmation';
import site from '../content/generated/site';
import { inventory, languages } from '../inventory';
import { appConfig } from './app.config';
import { serverRoutes } from './app.routes.server';
import { BOOKED } from './booked';
import { FREE_WEEKS } from './free-weeks';
import { LISTING } from './listing';
import { QUESTIONS } from './questions';
import { dayOf, seasonState, starts } from './season';
import { addDays } from './texts';

// The two dated seasons, or a year from today for a site with a single season.
const periods = (now: Date): Period[] => {
  const { season, shown } = seasonState(starts, '', null, now);
  const today = dayOf(now);
  return shown.length
    ? shown.map(({ name, years, start, end }) => ({ name, years, start, end }))
    : [{ name: season, years: null, start: today, end: addDays(today, 364) }];
};

const serverConfig: ApplicationConfig = {
  providers: [
    provideServerRendering(withRoutes(serverRoutes)),
    {
      provide: FREE_WEEKS,
      useValue: async (slug?: string) => {
        const now = new Date();
        return freeWeeks(
          await inventory(),
          site.apartments,
          periods(now),
          dayOf(now),
          languages,
          slug,
        );
      },
    },
    {
      provide: LISTING,
      useValue: async (roomId: number) => listingOf((await inventory()).rooms, roomId, languages),
    },
    { provide: BOOKED, useValue: confirm },
    {
      provide: QUESTIONS,
      useValue: async (roomId: number) => questionsOf((await inventory()).rooms, roomId),
    },
  ],
};

export const config = mergeApplicationConfig(appConfig, serverConfig);
