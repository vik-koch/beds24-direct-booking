import type { Charge } from './beds24/client';

export interface Checkout {
  booking: number;
  currency: string;
  charges: Charge[];
  // A Stripe locale, such as de.
  locale: string;
  // The confirmation page's address, without a query: it gets the session's ID.
  success: string;
  cancel: string;
}

// A Checkout Session for the booking's charges, by card, open for 30 minutes (ADR 18): the
// address of Stripe's page. An error names only the booking.
export async function createCheckout({
  booking,
  currency,
  charges,
  locale,
  success,
  cancel,
}: Checkout) {
  const key = process.env['STRIPE_KEY'];
  if (!key) throw new Error('STRIPE_KEY is not set: the restricted key of the Stripe account');
  const fields = new URLSearchParams({
    mode: 'payment',
    'payment_method_types[0]': 'card',
    locale,
    client_reference_id: String(booking),
    'metadata[booking]': String(booking),
    expires_at: String(Math.floor(Date.now() / 1000) + 30 * 60),
    success_url: `${success}?session={CHECKOUT_SESSION_ID}`,
    cancel_url: cancel,
  });
  charges.forEach(({ description, qty, amount }, index) => {
    const line = `line_items[${index}]`;
    fields.set(`${line}[quantity]`, String(qty));
    fields.set(`${line}[price_data][currency]`, currency.toLowerCase());
    fields.set(`${line}[price_data][unit_amount]`, String(Math.round(amount * 100)));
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
