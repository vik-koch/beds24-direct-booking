import {
  ApplicationConfig,
  CSP_NONCE,
  inject,
  mergeApplicationConfig,
  REQUEST_CONTEXT,
} from '@angular/core';
import { provideServerRendering, withRoutes } from '@angular/ssr';
import { listingOf, questionsOf } from '../beds24/client';
import { confirm } from '../confirmation';
import { inventory, languages, shownWeeks } from '../inventory';
import { appConfig } from './app.config';
import { serverRoutes } from './app.routes.server';
import { BOOKED } from './booked';
import { FREE_WEEKS } from './free-weeks';
import { LISTING } from './listing';
import { QUESTIONS } from './questions';

const serverConfig: ApplicationConfig = {
  providers: [
    provideServerRendering(withRoutes(serverRoutes)),
    // The request's, for the scripts a page rendered per request writes (ADR 24); none at build.
    {
      provide: CSP_NONCE,
      useFactory: () =>
        (inject(REQUEST_CONTEXT, { optional: true }) as { nonce?: string } | null)?.nonce ?? null,
    },
    { provide: FREE_WEEKS, useValue: shownWeeks },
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
