import type { Charge } from './beds24/client';

// The languages Stripe Checkout speaks; for another it chooses by the guest's browser.
const locales = (
  'bg cs da de el en en-GB es es-419 et fi fil fr fr-CA hr hu id it ja ko lt lv ms mt nb nl pl ' +
  'pt pt-BR ro ru sk sl sv th tr vi zh zh-HK zh-TW'
).split(' ');
export const localeOf = (tag: string) =>
  [tag, tag.split('-')[0]].find((one) => locales.includes(one)) ?? 'auto';

// An amount in the currency's smallest unit, as Stripe takes it: cents, or yen as they are.
export const minorUnits = (amount: number, currency: string) => {
  const { maximumFractionDigits = 2 } = new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
  }).resolvedOptions();
  return Math.round(amount * 10 ** maximumFractionDigits);
};

export interface Checkout {
  booking: number;
  currency: string;
  charges: Charge[];
  // The page's language tag, such as de-AT.
  language: string;
  // Stripe asks for it where the session does not give it.
  email: string;
  // The confirmation page's address, without a query: it gets the session's ID.
  success: string;
  cancel: string;
}

// A Checkout Session for the booking's charges, by card, open for about 30 minutes (ADR 18): the
// address of Stripe's page. An error names only the booking.
export async function createCheckout({
  booking,
  currency,
  charges,
  language,
  email,
  success,
  cancel,
}: Checkout) {
  const key = process.env['STRIPE_KEY'];
  if (!key) throw new Error('STRIPE_KEY is not set: the restricted key of the Stripe account');
  const fields = new URLSearchParams({
    mode: 'payment',
    'payment_method_types[0]': 'card',
    locale: localeOf(language),
    customer_email: email,
    client_reference_id: String(booking),
    'metadata[booking]': String(booking),
    // Stripe takes 30 minutes at least, counted from its own clock: a minute more.
    expires_at: String(Math.floor(Date.now() / 1000) + 31 * 60),
    success_url: `${success}?session={CHECKOUT_SESSION_ID}`,
    cancel_url: cancel,
  });
  charges.forEach(({ description, qty, amount }, index) => {
    const line = `line_items[${index}]`;
    fields.set(`${line}[quantity]`, String(qty));
    fields.set(`${line}[price_data][currency]`, currency.toLowerCase());
    fields.set(`${line}[price_data][unit_amount]`, String(minorUnits(amount, currency)));
    fields.set(`${line}[price_data][product_data][name]`, description);
  });
  const what = `a checkout for booking ${booking}`;
  const response = await fetch(
    `${process.env['STRIPE_URL'] || 'https://api.stripe.com'}/v1/checkout/sessions`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: fields,
      signal: AbortSignal.timeout(10_000),
    },
  ).catch(() => {
    throw new Error(`Stripe did not answer ${what}`);
  });
  if (!response.ok) throw new Error(`Stripe answered ${response.status} to ${what}`);
  const { url } = (await response.json().catch(() => ({}))) as { url?: string };
  if (!url) throw new Error(`Stripe answered ${what} without its page`);
  return url;
}
