import { inject, InjectionToken } from '@angular/core';
import type { ResolveFn } from '@angular/router';
import type { Listing } from '../beds24/client';
import type { Language } from '../content/schema';
import type { Age } from './choice';
import { fromServer } from './from-server';
import { LANGUAGE } from './texts';

// A paid booking as its confirmation shows it, the guests as the guest chose them. Not recorded
// where Beds24 has not yet taken the payment.
export interface Booked {
  booking: number;
  slug: string;
  arrival: string;
  adults: number;
  ages: Age[];
  amount: number;
  currency: string;
  recorded: boolean;
  listing: Listing | null;
}

// Provided on the server only, where it records the payment the first time it is asked. Unknown
// where the session proves no paid booking.
export const BOOKED = new InjectionToken<
  (session: string, language: Language) => Promise<Booked | 'unknown'>
>('booked');

// The booking of the session Stripe returned the guest with.
export const booked: ResolveFn<Booked | 'unknown' | null> = (route) => {
  const session = route.queryParamMap.get('session') ?? '';
  const load = inject(BOOKED, { optional: true });
  const language = inject(LANGUAGE);
  return fromServer(`booked ${session}`, load && (() => load(session, language)));
};
