# ADR 24: The Content Security Policy: hashes for the build's scripts, a nonce for a request's

Status: accepted, 2026-12-07. Group: stack.

## Context

The proxy sent `frame-ancestors 'none'` and nothing more. The security assessment in #419 found no
path for an injected script: Beds24's rich text passes a server-side allow-list sanitiser (ADR 11)
and everything else Angular's escaping. A policy that restricts scripts is defence in depth against
a future bug in either.

A page runs inline scripts from three sources: those the build writes into `index.html` (two of the
site's and Angular's event-replay contract), those Angular writes when it renders (its event-replay
bootstrap) and those the site writes on the server (the season's, ADR 8; the booking panel's; the
booking step's, which restores a guest's answers and differs per apartment). The content pages, the
credits and the guides are rendered once at build time, the others per request. Angular's `autoCsp`
hashes only `index.html`'s scripts and writes the policy as a `<meta>` element, which cannot hold
`frame-ancestors`.

## Decision

1. **The Node server sends the policy** on every page, as it needs each request's nonce. Traefik no
   longer sends one for the site: its header would replace the server's. It keeps
   `frame-ancestors 'none'` for the demo's simulated checkout page.
2. **The build's scripts run by their hashes.** At its first page the server hashes the inline
   scripts of the built `index.html` and of every page rendered at build time. They come from the
   repository's code and content, so a hash admits nothing injected. The pages rendered at build
   time stay so.
3. **A request's scripts run by its nonce.** The server makes a random nonce for each page and hands
   it to Angular through the request context as `CSP_NONCE`. Angular puts it on its bootstrap script
   and its components' styles; the site's own server scripts take it through `pageScripts()`.
4. **Styles stay inline** (`style-src 'self' 'unsafe-inline'`). The rendered pages carry dozens of
   `style` attributes, from the icons, custom properties and the map, which a nonce cannot cover,
   and a style runs no code. With a nonce in `style-src`, browsers would ignore `'unsafe-inline'`.
5. **`form-action`** names the site and the origin the booking step's post is redirected to: Stripe
   Checkout's, or the simulator's where `STRIPE_URL` points at it, so the demo and the tests run the
   production policy.
6. **Enforced from the start**, not report-only: the e2e suite opens the pages, draws their maps and
   fails on any violation, in every engine the suite runs.

The policy:
`default-src 'self'; script-src 'self' 'nonce-…' 'sha256-…'…; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self' <checkout>; frame-ancestors 'none'`.
`base-uri` is `'self'` because `index.html` sets `<base href="/">`.

## Options

<!-- prettier-ignore -->
| Option | For | Against | Result |
|---|---|---|---|
| Hashes for the build's scripts, a nonce for a request's | Every script is admitted by what made it; the pages rendered at build time stay files. | Two mechanisms; the server reads the build's pages at its first page. | Chosen. |
| A nonce only, every page rendered per request | One mechanism. | The content pages rendered on every visit; `index.html`'s scripts still need the nonce added by hand. | Rejected. |
| A nonce placeholder in the build's pages, replaced when sent | Keeps the files. | Stamps the nonce on anything that copies the placeholder. | Rejected. |
| Hashes of every script in the page sent | No nonce. | Would hash an injected script too, which defeats the policy. | Rejected. |
| Angular's `autoCsp` | Built in. | Hashes only `index.html`'s scripts; a `<meta>` policy cannot hold `frame-ancestors`. | Rejected. |
| No `'unsafe-inline'` for styles | Also stops injected styles. | Every `style` attribute rewritten, the icons' and MapLibre's included. | Rejected. |
| Report-only first | Shows violations without breaking a page. | Needs an endpoint for the reports; the suite already opens every kind of page. | Rejected. |

## What this rests on

- **Verified in a trial build (2026-12-07):** with `CSP_NONCE` provided, Angular puts the nonce on
  its components' `<style>` elements and its event-replay bootstrap, not on `index.html`'s scripts
  nor on scripts the site creates; a page rendered at build time has none.
- **Verified by the e2e suite in Chromium, Firefox and WebKit on CI:** the home page, an
  apartment's, a content page, the credits and the booking step with their maps run without a
  violation (Firefox without the maps: CI's has no WebGL). Every inline script of a page is covered
  by the nonce or a hash, and a second request gets another nonce, checked in Chromium alone, as no
  engine changes the headers. The booking flow reaches the simulated checkout under `form-action`.
- **Verified on a private test site with Stripe's test key (2026-12-08):** the booking step's post
  was redirected to Stripe Checkout under the policy, and cancelling there returned to the site. A
  paid return lands on the confirmation page, which the e2e suite's simulated payments reach under
  the policy.

## Consequences

- A new inline script written on the server goes through `pageScripts()`; one written into
  `index.html` or a page rendered at build time is hashed by itself.
- Embedding Stripe Checkout in the page (ADR 18's rejected option) would need Stripe's script and
  frame hosts in the policy.
- A script from another host needs its origin in `script-src`.
