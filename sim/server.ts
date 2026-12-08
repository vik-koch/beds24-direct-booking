import { createServer, type IncomingMessage } from 'node:http';
import { bookings, type Booking, type Held } from './bookings.ts';
import { roomCalendars } from './calendar.ts';
import { roomOffers } from './offers.ts';
import { propertyList } from './properties.ts';
import { checkoutPath, stripe, type Answer } from './stripe.ts';

const refreshToken = 'simulator';
// Beds24 failing while a booking is made, after its pages were served.
const offersFail = process.env['SIM_OFFERS_FAIL'] === 'true';

const routes: Record<
  string,
  {
    type: string;
    cost: number;
    needs?: string;
    data: (query: URLSearchParams, held: Held) => unknown[] | null;
  }
> = {
  '/v2/properties': { type: 'property', cost: 1.6, data: propertyList },
  '/v2/inventory/rooms/calendar': {
    type: 'calendar',
    cost: 1,
    needs: 'startDate and endDate',
    data: roomCalendars,
  },
  '/v2/inventory/rooms/offers': {
    type: 'offer',
    cost: 1,
    needs: 'arrival and departure',
    data: roomOffers,
  },
};

// Decoded once, so a character split between chunks stays whole. Its checkout page is public: a
// body larger than any the site sends is refused before it is read whole.
const body = async (request: IncomingMessage) => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    if ((size += chunk.length) > 1e5) throw new Error('A body over 100 kB');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
};

// `publicUrl` is where a browser reaches the simulator's checkout page. `webhook` is a property's
// booking webhook: the address and the custom header, as `name: value`.
export const sim = (
  publicUrl = 'http://localhost:4300',
  webhook?: { url: string; header: string },
) => {
  const [, name = '', value = ''] = /^([^:]+):\s*(.*)$/.exec(webhook?.header ?? '') ?? [];
  // Version 1: a cancellation is a `modify` too.
  const notify = (id: number, status: 'new' | 'modify') =>
    webhook &&
    fetch(`${webhook.url}?bookid=${id}&status=${status}`, {
      headers: name ? { [name]: value } : {},
    }).catch(() => undefined);
  let remaining = 100;
  let resets = 0;
  // Each access token with the time it expires.
  const tokens = new Map<string, number>();
  const book = bookings();
  const payments = stripe(publicUrl);
  const server = createServer(async (request, response) => {
    if (Date.now() >= resets) {
      remaining = 100;
      resets = Date.now() + 300_000;
    }
    const send = (status: number, answer: object, cost?: number) => {
      if (cost) remaining = Math.round((remaining - cost) * 10) / 10;
      response
        .writeHead(status, {
          'Content-Type': 'application/json',
          ...(cost && {
            'X-Request-Cost': cost,
            'X-Five-Min-Limit-Remaining': remaining,
            'X-Five-Min-Limit-Resets-In': Math.ceil((resets - Date.now()) / 1000),
          }),
        })
        .end(JSON.stringify(answer));
    };
    const fail = (code: number, error: string) =>
      send(code, { success: false, type: 'error', code, error });

    const url = new URL(request.url ?? '', 'http://sim');
    const method = request.method ?? 'GET';
    const answer = async (handle: (text: string) => Answer) => {
      const text = method === 'POST' ? await body(request).catch(() => null) : url.search.slice(1);
      if (text === null) return void response.writeHead(413, { Connection: 'close' }).end();
      const { status, body: content, location } = handle(text);
      const html = typeof content === 'string';
      response
        .writeHead(status, {
          ...(location && { Location: location }),
          ...(content && {
            'Content-Type': html ? 'text/html; charset=utf-8' : 'application/json',
          }),
        })
        .end(html ? content : content && JSON.stringify(content));
    };
    if (url.pathname.startsWith('/v1/'))
      return answer((text) =>
        payments.api(method, url.pathname, request.headers.authorization, text),
      );
    if (url.pathname.startsWith(checkoutPath))
      return answer((text) =>
        payments.checkout(method, url.pathname.slice(checkoutPath.length), text),
      );
    if (url.pathname === '/v2/authentication/token') {
      if (request.headers['refreshtoken'] !== refreshToken) return fail(401, 'Token not valid');
      const token = `access-${crypto.randomUUID()}`;
      tokens.set(token, Date.now() + 86_400_000);
      return send(200, { token, expiresIn: 86_400 }, 0.5);
    }
    const expires = tokens.get(String(request.headers['token']));
    if (!expires || expires <= Date.now()) return fail(401, 'Token not valid');
    // The simulator's stand-in for the control panel and Beds24's booking page. Only a change made
    // there calls the webhook: Beds24 sends none for the API's own (seen).
    const byHand = url.pathname === '/control-panel/bookings';
    if ((byHand || url.pathname === '/v2/bookings') && request.method === 'POST') {
      const text = await body(request).catch(() => null);
      if (text === null) return fail(413, 'The body is too large');
      const items = await Promise.resolve(text)
        .then((json) => JSON.parse(json) as Booking[])
        .catch(() => null);
      if (!Array.isArray(items)) return fail(400, 'A list of bookings is required');
      const results = book.post(items);
      for (const result of byHand ? results : []) {
        if (result.new) void notify(result.new.id, 'new');
        if (result.modified) void notify(result.modified.id, 'modify');
      }
      return send(201, results, 1.1);
    }
    // The bookings made through the API, by `id`, with their invoice and info items, and how often
    // the guest was notified, which Beds24 does not tell.
    if (url.pathname === '/v2/bookings' && request.method === 'GET') {
      const ids = url.searchParams.getAll('id').map(Number);
      const data = [...book.saved]
        .filter(([id]) => ids.includes(id))
        .map(([id, { invoiceItems, infoItems, ...booking }]) => ({
          id,
          ...booking,
          ...(url.searchParams.get('includeInvoiceItems') === 'true' && { invoiceItems }),
          ...(url.searchParams.get('includeInfoItems') === 'true' && { infoItems }),
        }));
      return send(200, { success: true, type: 'booking', count: data.length, data }, 1);
    }
    const route = routes[url.pathname];
    if (!route || request.method !== 'GET') return fail(404, 'Not found');
    if (offersFail && route.type === 'offer') return fail(500, 'Simulated failure');
    const data = route.data(url.searchParams, book.held);
    if (!data) return fail(400, `${route.needs} are required`);
    return send(
      200,
      {
        success: true,
        type: route.type,
        count: data.length,
        pages: { nextPageExists: false, nextPageLink: null },
        data,
      },
      route.cost,
    );
  });
  return Object.assign(server, { bookings: book.saved });
};

if (import.meta.main) {
  const port = Number(process.env['PORT'] ?? 4300);
  const url = process.env['SIM_WEBHOOK_URL'];
  const header = process.env['SIM_WEBHOOK_HEADER'] ?? '';
  sim(
    process.env['SIM_PUBLIC_URL'] ?? `http://localhost:${port}`,
    url ? { url, header } : undefined,
  ).listen(port, () => console.log(`Beds24 and Stripe simulator on port ${port}`));
}
