import type { Age } from './app/choice';
import type { Charge } from './beds24/client';

// The languages Stripe Checkout speaks; for another it chooses by the guest's browser.
const locales = (
  'bg cs da de el en en-GB es es-419 et fi fil fr fr-CA hr hu id it ja ko lt lv ms mt nb nl pl ' +
  'pt pt-BR ro ru sk sl sv th tr vi zh zh-HK zh-TW'
).split(' ');
export const localeOf = (tag: string) =>
  [tag, tag.split('-')[0]].find((one) => locales.includes(one)) ?? 'auto';

// An amount in the currency's smallest unit, as Stripe takes it, and back: cents, or yen as
// they are.
const scale = (currency: string) =>
  10 **
  (new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
    .maximumFractionDigits ?? 2);
export const minorUnits = (amount: number, currency: string) =>
  Math.round(amount * scale(currency));
export const majorUnits = (amount: number, currency: string) => amount / scale(currency);

// What the server sets in a session's metadata, so that the return can trust it: the booking, its
// stay with the guests as chosen, each child by its age, the attempt, the token of the guest's
// tab, and the language code the guest booked in.
export interface Hold {
  booking: number;
  roomId: number;
  arrival: string;
  adults: number;
  ages: Age[];
  attempt: string;
  language: string;
}

export interface Session {
  id: string;
  status: 'open' | 'complete' | 'expired';
  payment_status: 'paid' | 'unpaid' | 'no_payment_required';
  amount_total: number;
  created: number;
  currency: string;
  payment_intent: string | null;
  expires_at: number;
  metadata: Record<string, string | undefined>;
  url: string | null;
}

export interface Checkout {
  hold: Hold;
  currency: string;
  charges: Charge[];
  // The page's language tag, such as de-AT.
  language: string;
  // Stripe asks for it where the session does not give it.
  email: string;
  // The confirmation page's address, without a query: it gets the session's ID and the arrival.
  success: string;
  cancel: string;
}

// A call on Checkout Sessions with the restricted key; a read answers null where Stripe has no
// such session. An error names only what was asked, never a session's ID, which opens its
// confirmation.
async function call<T>(path: string, what: string, fields?: URLSearchParams): Promise<T | null> {
  const key = process.env['STRIPE_KEY'];
  if (!key) throw new Error('STRIPE_KEY is not set: the restricted key of the Stripe account');
  const response = await fetch(
    `${process.env['STRIPE_URL'] || 'https://api.stripe.com'}/v1/checkout/sessions${path}`,
    {
      method: fields ? 'POST' : 'GET',
      // The version the flow was tried on; from 2026-09-30 Stripe refuses payment_method_types.
      headers: { Authorization: `Bearer ${key}`, 'Stripe-Version': '2025-06-30.basil' },
      body: fields,
      signal: AbortSignal.timeout(10_000),
    },
  ).catch(() => {
    throw new Error(`Stripe did not answer ${what}`);
  });
  if (response.status === 404 && !fields) return null;
  if (!response.ok) throw new Error(`Stripe answered ${response.status} to ${what}`);
  return response.json().catch(() => {
    throw new Error(`Stripe answered ${what} unreadably`);
  }) as Promise<T>;
}

// A Checkout Session for the booking's charges, by card, open for about 30 minutes (ADR 18): the
// address of Stripe's page.
export async function createCheckout({
  hold,
  currency,
  charges,
  language,
  email,
  success,
  cancel,
}: Checkout) {
  const fields = new URLSearchParams({
    mode: 'payment',
    'payment_method_types[0]': 'card',
    locale: localeOf(language),
    customer_email: email,
    client_reference_id: String(hold.booking),
    'metadata[booking]': String(hold.booking),
    'metadata[room]': String(hold.roomId),
    'metadata[arrival]': hold.arrival,
    'metadata[adults]': String(hold.adults),
    // Never empty, which Stripe would take as no key at all.
    'metadata[ages]': JSON.stringify(hold.ages),
    'metadata[attempt]': hold.attempt,
    'metadata[language]': hold.language,
    // Stripe takes 30 minutes at least, counted from its own clock: a minute more.
    expires_at: String(Math.floor(Date.now() / 1000) + 31 * 60),
    // The arrival day gives the confirmation the stay's season before its first paint.
    success_url: `${success}?session={CHECKOUT_SESSION_ID}&arrival=${hold.arrival}`,
    cancel_url: cancel,
  });
  charges.forEach(({ description, qty, amount }, index) => {
    const line = `line_items[${index}]`;
    fields.set(`${line}[quantity]`, String(qty));
    fields.set(`${line}[price_data][currency]`, currency.toLowerCase());
    fields.set(`${line}[price_data][unit_amount]`, String(minorUnits(amount, currency)));
    fields.set(`${line}[price_data][product_data][name]`, description);
  });
  const what = `a checkout for booking ${hold.booking}`;
  const session = await call<Session>('', what, fields);
  if (!session?.url) throw new Error(`Stripe answered ${what} without its page`);
  return session.url;
}

// The ages as the server wrote them, or the count of a session from before them, whose ages are
// unknown. The account may hold other sessions, so anything else is no hold's.
function agesOf(ages?: string, children?: string): Age[] | null {
  if (ages === undefined)
    return /^\d{1,2}$/.test(children ?? '') ? Array<null>(Number(children)).fill(null) : null;
  try {
    const list: unknown = JSON.parse(ages);
    return Array.isArray(list) && list.every(Number.isInteger) ? list : null;
  } catch {
    return null;
  }
}

// The hold a session was created for, where the server created it.
export function holdOf({ metadata }: Session): Hold | null {
  const { booking, room, arrival, adults, ages, children, attempt, language } = metadata;
  const kept =
    booking && room && arrival && adults && attempt && language && agesOf(ages, children);
  return kept
    ? {
        booking: Number(booking),
        roomId: Number(room),
        arrival,
        adults: Number(adults),
        ages: kept,
        attempt,
        language,
      }
    : null;
}

// Only an ID of Stripe's shape is asked for, so the address cannot name another path.
export const readSession = (id: string) =>
  /^cs_\w+$/.test(id) ? call<Session>(`/${id}`, 'a returned session') : Promise.resolve(null);

// A mark in the session's metadata, such as that its payment is recorded.
export const markSession = (id: string, mark: 'recorded' | 'released', booking: number) =>
  call(
    `/${id}`,
    `the mark of booking ${booking}'s session`,
    new URLSearchParams({ [`metadata[${mark}]`]: '1' }),
  );

// The sessions created in the last given seconds, newest first.
export async function recentSessions(seconds: number) {
  const sessions: Session[] = [];
  for (let after = ''; ; after = sessions.at(-1)!.id) {
    const since = Math.floor(Date.now() / 1000) - seconds;
    const page = await call<{ data: Session[]; has_more: boolean }>(
      `?created[gte]=${since}&limit=100${after && `&starting_after=${after}`}`,
      'the recent sessions',
    );
    if (!page) throw new Error('Stripe answered 404 to the recent sessions');
    sessions.push(...page.data);
    if (!page.has_more) return sessions;
  }
}

// The unpaid session of a tab's attempt whose week is not yet freed. A session is open for 31
// minutes, so the last hour's hold it.
export const heldSession = async (attempt: string) =>
  (await recentSessions(3600)).find(
    ({ metadata, payment_status }) =>
      metadata['attempt'] === attempt && payment_status === 'unpaid' && !metadata['released'],
  ) ?? null;

// Stripe refuses a session that is no longer open, such as one paid meanwhile.
export const expireSession = (id: string, booking: number) =>
  call(`/${id}/expire`, `the expiry of booking ${booking}'s session`, new URLSearchParams());
