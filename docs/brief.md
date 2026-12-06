# Project brief

Status: the working brief, last revised 2026-12-04. A decision that weighed real alternatives and
would be costly to change also gets a short ADR in `docs/adr/`.

## What it is

A direct-booking website for a small business that rents holiday apartments by the week in a
mountain resort: two apartments now, four soon. Today the apartments are bookable on Booking.com
only. The website offers the same weeks at a lower price, because no commission is paid.

Beds24 is the property management system: it holds availability, prices and bookings, connects the
channels (Booking.com now, Airbnb next), and holds the bookings. The website shows what Beds24
knows, books the chosen week through its API and takes the payment through Stripe Checkout.

The repository is public as a portfolio piece and carries a fictional demo only: _Firn & Farn_, an
invented business with three apartments in two houses in Saalbach in Austria, in German and English.
The village is real; the houses, the prices and the tourist tax are made up. The real business
(another country, its own two languages) is a private deployment that uses only what the public
repository publishes. Nothing about the real business goes into the public repository.

## Goals

1. A visitor finds a free week, sees its price and books it directly, on a phone as easily as on a
   desktop.
2. The site is the business's official page: who they are, where the apartments are, how to get in
   touch.
3. Guests find the practical guides there (self check-in, waste, FAQ), linked by QR code from
   printed sheets in the apartments.
4. The site is found: search engines get complete, fast, well-structured pages in both languages.
5. The legal pages a business in its country needs are complete.

## Non-goals in phase 1

- No database and no content editor: content comes from files in the repository.
- No booking database and no card entry: Beds24 holds the bookings and Stripe's page takes the card
  (ADR 18).
- No accounts, no guest messaging, no own reviews.
- No second environment: one deployment per site.

## Decisions so far

<!-- prettier-ignore -->
| Topic | Decision | Why |
|---|---|---|
| PMS | Beds24 | Strongest API for the price at this size. |
| Framework | Angular with SSR, content pages prerendered | Known framework; the new things are the workflow and the UI. |
| Server | One Node process: the SSR server with the booking step and an in-memory cache | The API token stays on the server; Beds24 limits calls to 100 credits per 5 minutes; a refresh costs about 3. No Redis, no separate backend. |
| Booking step | Own week view and booking form, asking what Beds24's booking questions ask ([ADR 19](adr/0019-the-booking-form-asks-what-beds24-asks.md)), built with Signal Forms and spartan/ui's fields ([ADR 20](adr/0020-the-booking-form-in-signal-forms.md)); the server books the week through the Beds24 API and the guest pays on Stripe Checkout ([ADR 18](adr/0018-booking-through-the-api-and-stripe-checkout.md)) | The framed Beds24 form loses the guest's details at the payment. Beds24 holds the booking and Stripe the payment, so the site still stores nothing. |
| Primary view | A stay picker per apartment: a list of stays with price or "booked", and a calendar of months behind a switch. The home page shows the list with one price column per apartment | The demo's stays are Saturday to Saturday, a deployment's arrival weekday is its Beds24 setting; not every week is bookable. A week with any night taken shows as unavailable. |
| Listing | A Beds24 room is the listing (one apartment); a property is the group above it that carries address, coordinates, check-in times and house rules. A property may hold one room or several. Every property of a site prices in one currency: the site shows each price in the first listed room's currency, and properties in different currencies are not supported | The real business uses one property per apartment; the demo can show both shapes. The API keys availability and prices by room, so this costs nothing. |
| Bookable weeks | Derived from Beds24, not hard-coded: a week starts and ends on days without the "no check-in or out" override, has seven free, priced nights, none inside it open for arrival, a rate and an arrival day whose stay limits allow seven nights, and starts no sooner than the price rule's lead time; a blackout closes the weeks it touches. A period Beds24 opens otherwise is not offered, and the host is alerted (`setting-up-booking.md`) | Verified in the spike and on a real account; the weekday and the lead time stay Beds24 settings. The calendar applies neither the lead time nor a near-term or exceptional blackout of the booking rules, so the site does. |
| Week price | The sum of the daily prices from the calendar call times the property's booking page multiplier (a string such as `*0.9`); cleaning is part of the daily price | Matches `offers` and the Beds24 form, which apply the multiplier; `calendar` does not. One call for the whole grid, checked against `offers` in a test. |
| Pictures | The content file lists each listing's pictures: a source (a Beds24 picture URL or a local file), alternative texts per language, and an optional season: a picture with a season shows in that season only. Only listed pictures are shown, in the order of the list. Pictures from square to 2:1 are accepted. The build converts them to WebP in several widths and serves its own copies ([ADR 10](adr/0010-pictures-converted-at-build-time.md)) | The site is one more channel: Beds24 is the source for everything a channel can carry, and the content keeps only what none can, such as an interactive floor plan. Beds24 holds pictures with a position, a caption per language and tags, but the API returns no pictures yet (announced), so until then the list lives in the content, shaped like Beds24's. The Beds24 gallery also holds pictures of both seasons for the channels, so the list selects and tags. The files are PNGs of up to 2000 px and several MB without cache headers, so linking them directly is out. Technical debt: the list moves to the API when it can. |
| Guests | A room is taken by its total: any guest may be an adult, and where Beds24 asks for children they are counted apart for the tourist tax. Each child has an age, and a baby under the deployment's age counts towards neither, or only towards the guests where its apartment says so ([ADR 21](adr/0021-the-childrens-ages-in-an-info-item.md)). Supported: `maxAdult` empty or equal to `maxPeople`, and `maxChildren` empty, 0 or at least `maxPeople − 1`. Any other room is logged as a warning when the data is loaded and treated by its total | The apartments are for families and friends alike; supporting stricter rooms would cost code and tests no deployment needs. |
| Tourist tax | Shown beside the week price as its own line, from the property's obligatory upsell item (amount per adult per night); the total with tax appears once the guest count is chosen | The Beds24 form adds it the same way: week price plus amount × adults × nights. |
| Cache | In memory: an answer is served for 2 minutes and then refreshed behind the page, and the last good one for up to 24 hours while Beds24 cannot be reached (ADR 6) | Beds24 allows 100 credits per 5 minutes, and an outage should not empty the site at once. Keeping the last answer on disk across a restart is not built. |
| Other stay lengths | A contact address, no UI. Whole multiples of a week can be allowed in Beds24 through the maximum stay | Rare, and usually longer than a week. |
| Content | Beds24 holds what describes and prices a listing: availability, prices, capacity, size, sleeping layout and feature codes, check-in times, coordinates, tourist tax, and the listing's texts per language. The content files hold what Beds24 cannot: per listing a room ID, a slug, the pictures and its own pages; and the site itself: its wording, season content, guides, company and legal pages | The business edits a listing in one place and it shows after the next cache refresh, without a deployment. Pictures are not in the API. An apartment's page takes the room's booking-engine description (`roomDescription`, "Room Description 1", rich text that passes a sanitiser), and from the property the house rules and the check-in and check-out times; its card on the home page takes the room's headline (`contentHeadline`). The room's plain description (`contentDescription`) is not used. The apartment's name is always the content file's; a text Beds24 leaves empty, or a rich text with nothing left after the sanitiser such as `<p><br></p>`, is left out with its heading. Beds24's other texts stay for its booking page and the channels. |
| Languages | Two per deployment, language in the URL (`/de/…`, `/en/…`), an explicit switch; the texts are keyed files in the deployment's content (ADR 4) | One domain keeps the search ranking together. |
| Seasons | A content dimension, switched like a colour scheme: both seasons' content is in the HTML, one attribute selects, the default follows the date. A deployment lists a winter, a summer or both, each by the day it starts; one season means no switch ([ADR 8](adr/0008-the-season-in-the-page.md)). Phase 1: hero pictures, activity texts, accent colours, the map's colours, which weeks open first | A visitor looking at a July week should see summer. The distinctive feature, at a small cost. |
| Page structure | One scrolling home page (hero, free weeks, apartments, map); own routes for each apartment, the booking step, the FAQ, the company page and the legal pages. Every page and its address is in `site-map.md` | Seamless browsing, and a URL per apartment for search. |
| Map | An open map: MapLibre with the town's tiles served by the site, restyled per season, and walking routes to the places computed by a script ([ADR 14](adr/0014-the-map.md)) | No consent banner, no billing key. |
| Reviews | None on the site | Booking.com's reviews come only from its own bookers, so a direct guest can never add one, and its API's review texts may not be published. Reviews a visitor trusts come from a platform the business does not control: see later phases. |
| Tracking | None on the site. The search terms that find it come from Google Search Console, outside the site | Goal: no cookie banner and no visitor data with a third party. A search engine does not pass the search terms to the page. |
| UI | Tailwind with spartan/ui's copy-in components (ADR 4) and Lucide, the icon set those components use; the stay picker is built from native radio buttons and Angular Aria's grid, as a spike decided (ADR 4's conditions); the free-weeks list is an Angular Aria grid | No self-built components; two custom themes stay easy. |
| Repo shape | One Angular app, no workspace tool, no libraries; the simulator in a second folder | The code is small. |
| Beds24 simulator | Small own server that answers in the recorded response shapes from fictional data; it is the demo's runtime backend and the e2e tests' backend; it takes bookings and plays Stripe Checkout | The demo has no real Beds24 account or token; the booking flow needs state. The real recordings stay private as the reference. |
| Name | Repository `beds24-direct-booking`; the demo at `beds24.vikkoch.com`, not indexed, its checkout plainly marked as simulated | Says what it is and is findable. The seasons go into the tagline: "seasonal rental" means something else. |
| Beds24 coupling | The site talks to Beds24 directly: one `beds24` module with the client, the cache and the mapping into the site's own weeks. Its code says room, as Beds24 does; "apartment" is a word of the content. One unit per room type. No provider interface | One provider is the truth at this size; a second would change the simulator and the booking step too. The mapping exists because the wire shapes are awkward, not for swapping. |
| Hosting | One small VM per site (1 GB works with a capped SSR heap and swap, 2 GB is comfortable), images built in CI | The Beds24 production token wants an IP whitelist, so a static address. No database and mostly prerendered pages keep it small. |
| Proxy | Traefik in front, routing by container labels, on every VM | TLS, redirects and headers need a proxy anyway, and there compression covers rendered pages and static files with no dependency in the app; one compose file then serves the shared demo VM and a site's own VM. |
| Stack | A `web` container (SSR and the booking step); a `sim` container on the demo only | Nothing else is needed. No observability stack on a site's VM: an external uptime check, and failures the host must act on mailed to the host (ADR 22). |
| Demo | Runs on an existing shared VM beside other stacks, under a subdomain of the author's domain | The proxy there discovers stacks by label, so nothing on it changes. |
| Preview lock | Basic auth in the Node server from one environment variable, off when unset | Lets the business review the real site before release and keeps crawlers out; behaves the same on every host. |
| Private site | A private repository builds its own image from a public tag plus its content | Pages are prerendered, so content is needed at build time. Configuration, not a fork. |
| Demo and real site | The demo is a deployment, never a mode: no demo-only features in the app. What differs is content, configuration and the Beds24 address (the simulator) | Keeps one scope and one code path. National differences (imprint, tax wording, registration numbers, mediation) are content and optional fields. |
| Render modes | No client-only routes. Pages that show listings or the stay picker (home, apartment) are rendered on the server per request from the cache; guides, company and legal pages are prerendered. Links to these pages load them in full; no availability route (ADR 6) | Prices and listing texts are in the HTML for search and without a late pop-in; one hydration path. |
| Design first | A design round before the first slice: two or three directions for the home page and the stay picker, phone first, both seasons; the chosen one becomes HTML mock-ups on the real Tailwind tokens and the design language | The UI is the new part. |
| Testing | The e2e suite on Chromium desktop, WebKit with an iPhone device and Firefox desktop, a test no engine could change in Chromium alone; details in `working-agreements.md`. A feature is not checked in Safari or with VoiceOver: an accepted risk, covered by one check on a real iPhone before the first release guests rely on ([issue 100](https://github.com/vik-koch/beds24-direct-booking/issues/100), recorded in ADR 4). The Mac and VoiceOver were not tried, a risk the maintainer accepted | Small suite, phone visitors, Safari is where sites break. The maintainer has no Apple hardware, and nothing else runs Safari or VoiceOver. |
| Accessibility | Built in from the first slice: contrast checked on both season palettes' tokens, axe in the e2e suite, keyboard and focus rules; details in `working-agreements.md` | Cheaper than a pass at the end, and it shapes the palettes and the stay picker. |
| Releases | Deployment from `main` only: a merge deploys the demo. No planned increments: issue by issue. A tag marks a state the private site can pin: `0.1.0` when CI/CD runs and the demo is live with the simulator, a `0.x.0` after a slice the private site wants, `1.0.0` when the real site is live | Slices are planned as issues in a milestone, not as versions. |
| Agentic practices | From the start: the reviewer agent, the screenshot matrix (2 languages × 2 seasons × phone and desktop), and hooks for format and lint. Installed skills for Angular and for design work; a project skill of our own when a procedure has been done twice | Three to practise first; more when one has become routine. The list to choose from is in `working-agreements.md`. |
| Working mode | Viktor writes an issue's intent, Claude plans in the issue, commits with co-authorship and opens the pull request; a reviewer agent on another model comments there; Viktor accepts and merges. Details in `working-agreements.md` | Honest authorship, no relaying between agents, and the process itself is part of what the project shows. |

## Open decisions

- **The real site's logo.** The wordmark stands in for it at the start. Its name and domain are
  decided, outside this repository; `.com` as the main domain, the national domain redirecting to
  its language. The production token's IP allowlist is set up as ADR 18 and `setting-up-booking.md`
  say.

## Later phases

- Airbnb as second channel (business setup, no code).
- Reviews on an independent platform, Google's for a start: direct guests asked for one after their
  stay, and the rating with a link on the site.
- Analytics, self-hosted and without consent: where visitors come from and how far they get towards
  a booking.
- Local events in the week view from the resort's public feed.

## Rough order

1. Done: the API and booking page spike, in `beds24-findings.md`.
2. Done: the repository: these documents; the first ADRs (why Beds24 and an own site, then the
   stack); the scaffold with lint, tests and CI.
3. Done: the simulator with fictional data in the recorded shapes, and the demo deployed from
   `main`: `0.1.0`.
4. Done: the design round, the structure in `site-map.md`, then the visual direction in `DESIGN.md`.
5. Done: slices, each building its part of `site-map.md`: shell with languages and the notice;
   seasons with the switch, the hero and the picture credits; the free-weeks list; apartment pages
   with the stay picker; map; guides and FAQ; company and legal pages; what search engines read, and
   accessibility, in each slice. A separate performance pass was not made.
6. Done: the site public for the payment provider's review, then the booking step: an own form, the
   booking through the API, the payment through Stripe Checkout (ADR 18), released as `0.8.0`.
7. The private deployment: real content, legal texts, domain: `1.0.0`, first as a release candidate.

Beside this runs the business work: the listings' migration to Beds24 and the channel connection.

Estimate: about a month to a live demo; six to eight weeks to the real site, where the calendar time
goes into name, logo, pictures, texts and legal pages.
