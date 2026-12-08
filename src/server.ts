import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import { seasonState, starts } from './app/season';
import { address, fallback, indexed } from './app/texts';
import { bookingStep, cancelled, returning } from './booking-step';
import site from './content/generated/site';
import { buildHashes, nonce, policy } from './csp';
import { inventory, languages } from './inventory';
import { startSettling } from './settle';

const app = express();
app.disable('x-powered-by');
// The headers the proxy replaces on every request; Angular drops any other forwarded header.
const angularApp = new AngularNodeAppEngine({
  trustProxyHeaders: [
    'x-forwarded-for',
    'x-forwarded-host',
    'x-forwarded-port',
    'x-forwarded-proto',
    'x-forwarded-server',
  ],
});
// The client's address is the one the proxy in front of the site forwards.
app.set('trust proxy', 'loopback, uniquelocal');

// Every answer carries the policy, a built page's file too (ADR 24). The build's scripts are read
// at the first request, once the build is complete; the dev server builds no index.html: no policy.
const built = join(import.meta.dirname, 'index.server.html');
let hashes: string[] | undefined;
app.use((_req, res, next) => {
  res.locals['nonce'] = nonce();
  hashes ??= existsSync(built)
    ? buildHashes(import.meta.dirname, join(import.meta.dirname, '../browser'))
    : undefined;
  if (hashes) res.set('Content-Security-Policy', policy(hashes, res.locals['nonce']));
  next();
});

const digest = (text: string) => createHash('sha256').update(text).digest();
const same = (given: string, secret: string) => timingSafeEqual(digest(given), digest(secret));

// Beds24 calls this when a booking is made or changed (docs/setting-up-booking.md), with its own
// secret, so before the password: version 1 by GET, version 2 by POST with a body never read.
const webhookSecret = process.env['BEDS24_WEBHOOK_SECRET'];
if (webhookSecret)
  app.all('/beds24/booking', (req, res) => {
    if (!same(req.get('x-webhook-secret') ?? '', webhookSecret)) return void res.status(401).end();
    inventory.renew().catch(() => undefined);
    res.status(204).end();
  });

// A site under test answers only with its password, under any user name, and no shared cache
// may keep what it answers.
const password = process.env['SITE_PASSWORD'];
if (password) {
  app.use((req, res, next) => {
    const [scheme, encoded = ''] = req.headers.authorization?.split(' ') ?? [];
    const given = /:(.*)/s.exec(Buffer.from(encoded, 'base64').toString())?.[1] ?? '';
    res.set('Cache-Control', 'private, no-store');
    if (scheme === 'Basic' && same(given, password)) return next();
    res.set('WWW-Authenticate', 'Basic realm="site", charset="UTF-8"').status(401).end();
  });
}

// With the address's query, which may carry the visitor's guests.
app.get('/', (req, res) => {
  const language = req.acceptsLanguages(languages) || languages[0];
  res.vary('Accept-Language').redirect(`/${language}${req.originalUrl.slice(1)}`);
});

// The header X-Robots-Tag keeps search engines out of a deployment that is not INDEXED;
// robots.txt never does, or they would not read that header.
app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').send(`User-agent: *\nAllow: /\n\nSitemap: ${site.url}/sitemap.xml\n`);
});
// Every page of every language by its key, an apartment's by its slug too.
const everyPage: [string, string?][] = [
  ...['home', 'confirmation', 'credits', ...site.pages].map((page): [string] => [page]),
  ...site.apartments.flatMap(({ slug, pages = [] }) =>
    ['apartment', 'book', ...pages].map((page): [string, string] => [page, slug]),
  ),
];

// Every indexed page in every language, each with its alternates. The pages rendered on each
// request show the season's pictures, so they changed when it started.
app.get('/sitemap.xml', (_req, res) => {
  const start = seasonState(starts, '', null, new Date()).shown[0]?.start;
  const pages = everyPage.filter(([page, slug]) => indexed(page, slug));
  const urls = pages.flatMap(([page, slug]) => {
    const alternates = [
      ...site.languages.map((language) => [
        language.code,
        site.url + address(language, page, slug),
      ]),
      ['x-default', site.url + fallback(page, slug)],
    ]
      .map(([tag, href]) => `<xhtml:link rel="alternate" hreflang="${tag}" href="${href}"/>`)
      .join('');
    const modified =
      start && (page === 'home' || page === 'apartment') ? `<lastmod>${start}</lastmod>` : '';
    return site.languages.map(
      (language) =>
        `<url><loc>${site.url + address(language, page, slug)}</loc>${modified}${alternates}</url>`,
    );
  });
  res
    .type('application/xml')
    .send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`,
    );
});

// A page's path in the other language, under a language's prefix, leads to the page in that one.
const own = new Set(
  site.languages.flatMap((one) => everyPage.map((page) => address(one, ...page))),
);
const elsewhere = new Map<string, string>();
for (const language of site.languages)
  for (const page of everyPage)
    for (const other of site.languages) {
      const from = `/${language.code}${address(other, ...page).slice(other.code.length + 1)}`;
      if (!own.has(from)) elsewhere.set(from, address(language, ...page));
    }
app.use((req, res, next) => {
  const to = elsewhere.get(req.path);
  if (to) res.redirect(301, to + req.originalUrl.slice(req.path.length));
  else next();
});

for (const language of site.languages) {
  const { code, paths } = language;
  const step = `/${code}/${paths.apartments}/:slug/${paths.book}`;
  app.post(step, express.urlencoded({ extended: false }), bookingStep(language));
  app.get(step, returning, cancelled);
  app.get(address(language, 'confirmation'), returning);
}

app.use(
  express.static(join(import.meta.dirname, '../browser'), {
    maxAge: '1y',
    cacheControl: !password,
    index: false,
    redirect: false,
  }),
);

// Pages are only read: another method is not found, as Angular's server throws on some, as TRACE.
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  angularApp
    .handle(req, {
      language: req.acceptsLanguages(languages) || languages[0],
      nonce: res.locals['nonce'],
    })
    .then((response) => (response ? writeResponseToNodeResponse(response, res) : next()))
    .catch(next);
});

if (isMainModule(import.meta.url)) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, () => console.log(`Listening on http://localhost:${port}`));
  // Payments whose guest did not come back, on the server's Stripe account (ADR 18, decision 5).
  if (process.env['STRIPE_KEY']) startSettling();
  // Whatever the webhook does not report, such as a week the host closed, shows within 5 minutes
  // on a site nobody visits too.
  setInterval(() => inventory.refresh().catch(() => undefined), 5 * 60_000);
}

// The Angular CLI's dev server and build import this handler.
export const reqHandler = createNodeRequestHandler(app);
