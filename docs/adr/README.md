# Decisions

Every decision that shapes the project, with the options that were weighed. The ADRs are numbered in
the order they were written and grouped here by what they are about. A new ADR gets its line in this
index in the same pull request.

## Product

What is built, for whom, and where its boundaries are.

<!-- prettier-ignore -->
| ADR | Decision | Status |
|---|---|---|
| [1](0001-beds24-and-an-own-website.md) | Beds24 holds the bookings, an own website shows them | Accepted; its booking step replaced by 18 |
| [16](0016-the-floor-plan.md) | The floor plan: one drawing without text shown as a picture, its zones and their names in the apartment's file | Accepted |
| [18](0018-booking-through-the-api-and-stripe-checkout.md) | The booking step: an own form books the week through the Beds24 API, the guest pays on Stripe Checkout, the server records the payment and stores nothing | Accepted; its form's fields settled by 19 |
| [19](0019-the-booking-form-asks-what-beds24-asks.md) | The booking form asks what Beds24's booking questions ask: Beds24 decides fields, answers required and order; the site labels the standard fields and validates every answer; a property books only when its Beds24 booking rules ask for the full payment the site takes | Accepted |
| [21](0021-the-childrens-ages-in-an-info-item.md) | Each child has an age; a baby under the deployment's age is not taxed and counts towards the guests only where its apartment says so, and the ages reach Beds24 as an info item | Accepted |
| [22](0022-alerts-to-the-host-by-e-mail.md) | Failures the host must act on are mailed to the host over SMTP with a login that opens no guest mail: one the site can see end when it begins, changes and ends, another once; no guest data; every alert in the deploy guide's table | Accepted |

## Stack

The technology the site is built with and runs on.

<!-- prettier-ignore -->
| ADR | Decision | Status |
|---|---|---|
| [4](0004-the-stack.md) | The stack: Angular with server rendering, keyed text files, spartan/ui and Tailwind | Accepted |
| [5](0005-the-simulator.md) | The simulator: TypeScript run by Node, a computed calendar, the business as one JSON file | Accepted |
| [6](0006-beds24-data-in-a-page.md) | Beds24 data reaches a page through a resolver whose source exists on the server only | Accepted; its cache renewed by 25 |
| [7](0007-hosting-and-delivery.md) | Hosting and delivery: CI builds the images and pushes the demo over SSH; a tag names a release | Accepted |
| [8](0008-the-season-in-the-page.md) | The season in the page: both seasons in the HTML, an inline script picks one before the first paint, local storage remembers a choice | Accepted |
| [10](0010-pictures-converted-at-build-time.md) | Apartment pictures are converted to WebP in several widths at build time, with sharp | Accepted |
| [11](0011-rich-text-sanitised-on-the-server.md) | Beds24's rich text is sanitised on the server with sanitize-html, to a small allowlist | Accepted |
| [13](0013-the-booking-view-in-a-cookie.md) | The booking panel's view in a cookie that the server reads, so the remembered view is rendered at the first paint | Accepted |
| [14](0014-the-map.md) | The map: MapLibre with the town's tiles served by the site, a Protomaps style in the theme's colours, walking routes computed by a script | Accepted |
| [17](0017-content-pages-in-markdown.md) | Content pages are Markdown files per language, turned into HTML by the content build with marked; what a page would not style is refused; an apartment may have its own; a page no navigation links is unlisted; a page may end with a map of its own places | Accepted |
| [20](0020-the-booking-form-in-signal-forms.md) | The booking form: Angular's Signal Forms with spartan/ui's fields, native controls where the browser fills them in, each answer checked by a plain function the server shares; zod/mini tried and measured | Accepted |
| [23](0023-the-site-name-measured-at-build-time.md) | The site's name is measured in the theme's font at build time with fontkit, and its limit is its width | Accepted |
| [24](0024-the-content-security-policy.md) | The Content Security Policy, sent by the Node server: the build's inline scripts run by their hashes, a request's by its nonce; styles stay inline | Accepted |
| [25](0025-the-booking-webhook-renews-the-cache.md) | Beds24's booking webhook renews the cache, with a secret in a header; a timer renews it every 5 minutes whatever the traffic | Accepted |

## Process

How the project is developed, reviewed and released.

<!-- prettier-ignore -->
| ADR | Decision | Status |
|---|---|---|
| [2](0002-reviewer-agent.md) | The reviewer agent is a local command | Accepted |
| [3](0003-agent-identities.md) | Each agent has its own identity on GitHub | Accepted |
| [9](0009-ci-in-the-playwright-image.md) | The CI check runs in the Playwright image, whose tag must match the installed package | Accepted |
| [12](0012-ci-in-parallel-jobs.md) | The CI check runs in parallel jobs: the e2e suite one engine per job and WebKit over two, the static checks beside them | Accepted |
| [15](0015-map-data-in-a-weekly-pull-request.md) | Fresh map data comes as a weekly pull request from a workflow of its own; the deployment never fetches it | Accepted |
