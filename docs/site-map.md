# Site map

The site's pages and their addresses, what the header and footer hold, and the sections of the home
page. It fixes structure only: the look comes from the design round, and each slice builds its part
of what is listed here. The addresses are the demo's, in German and English; another deployment
translates the fixed parts into its own two languages.

## Pages

Every page sits under a language prefix. A fixed part of an address is translated; an apartment's
slug is the same in both languages and comes from the deployment's content.

<!-- prettier-ignore -->
| Page | German | English |
|---|---|---|
| Home | `/de` | `/en` |
| An apartment | `/de/wohnungen/<slug>` | `/en/apartments/<slug>` |
| Booking step | `/de/wohnungen/<slug>/buchen` | `/en/apartments/<slug>/book` |
| An apartment's own page | `/de/wohnungen/<slug>/<path>` | `/en/apartments/<slug>/<path>` |
| Zirbe's way there, with a map | `/de/wohnungen/zirbe/anfahrt` | `/en/apartments/zirbe/getting-here` |
| Zirbe's guide, unlisted | `/de/wohnungen/zirbe/wohnungsmappe` | `/en/apartments/zirbe/guide` |
| Booking confirmation | `/de/buchungsbestaetigung` | `/en/booking-confirmation` |
| FAQ | `/de/haeufige-fragen` | `/en/faq` |
| Company, with contact | `/de/ueber-uns` | `/en/about` |
| Parking, with a map | `/de/parken` | `/en/parking` |
| Imprint | `/de/impressum` | `/en/imprint` |
| Privacy | `/de/datenschutz` | `/en/privacy` |
| Rental terms | `/de/agb` | `/en/terms` |
| Picture credits | `/de/bildnachweis` | `/en/picture-credits` |

- **The application's own pages** are the home page, an apartment's page, the booking step, the
  confirmation and the picture credits. Every other page is a content page: its key, address and
  text come from the deployment's content ([`content.md`](content.md)). The demo's are the FAQ, the
  company page, parking, the imprint, the privacy page and the rental terms. A content page may end
  with a map of its own places.
- **The demo's apartments** have the slugs `zirbe`, `laerche` and `ahorn`.
- **The address without a prefix** (`/`) redirects to the home page in the browser's language if the
  deployment has it, and in the deployment's first language otherwise.
- **Another language's path** under a prefix, such as `/de/apartments/zirbe`, redirects permanently
  to the same page in the prefix's language, `/de/wohnungen/zirbe`, with its query, and a home-page
  section's anchor of the other language, such as `/de#free-weeks`, leads to the section.
- **The guests** are chosen once for every apartment and kept as `?adults=4&child=5&child=1` on the
  home page, an apartment's page and every link between the pages: one `child` per child with its
  age, empty (`child=`) until it is chosen. Two adults without children, the default, leave the
  address bare. A value beyond what any apartment takes is held to it, in the page and the address;
  an age that is not a whole number from 0 to 17 is not chosen. `children=` is not read.
- **The booking step** belongs to one apartment and takes the stay as query parameters, which are
  not translated. The stay is in the address so that a reload or a shared link keeps it. Opened
  without a stay, or with one that is not free or too many guests, it says so and links back to the
  apartment's page and its stay picker; the same where the apartment takes no booking on the site or
  Beds24 cannot be reached. Otherwise it shows the stay with its total and the booking form.
- **The booking form posts to the booking step's own address.** The server books the week and
  redirects to Stripe Checkout, or back to the step with `problem` in the query: `taken` shows the
  week as no longer free, while `busy`, `limit` and `answers` keep the form under a line that says
  what happened. A reload of the step then never posts again.
- **The confirmation** has one address per language, because Stripe returns the guest to it with
  `?session=` and the session's ID, and with the stay's `arrival`, which gives the page the stay's
  season as on the booking step. The server reads the session from Stripe and records a paid one in
  Beds24 the first time (ADR 18); the page then shows the stay, the amount paid and the booking's
  number. A session that is not paid, or not one the site created, says only that the address names
  no paid booking; while Stripe cannot be reached, the page asks for a reload (503). It is rendered
  per request and never cached. Once it shows a booking, the answers the tab kept for the booking
  step are deleted.
- **Stripe Checkout's way back** leads to the booking step, with the stay and `cancelled=` and the
  tab's attempt in the query. The server frees the week, unless the payment went through meanwhile,
  and redirects to the step without it, or with `problem=busy` where Beds24 or Stripe failed, to try
  again. A post first frees the week the tab's last post holds, and a step that shows the tab's last
  posted week as taken goes the same way back once, so that the guest's own hold, after the
  browser's back button, never makes the week look taken.
- **The answers are kept in the tab** (`sessionStorage`, `booking`) as the guest types, and filled
  in before the page is painted: a guest field in every apartment's form, a property's own question
  where the same question is asked. They are deleted once the confirmation shows a booking.
- **An apartment's own pages** are content pages that belong to it, below its address. Its page
  links them from folds of its own under "Good to know", after Beds24's, each with an icon, a title
  and a text the content gives.
- **Public or unlisted:** a site page is public when the header or the footer links it, an
  apartment's page when a fold under "Good to know" does; a fold's link to a site page does not make
  it public. A public page is indexed. Any other is unlisted: it carries `noindex`, no navigation
  links to it, and a guest reaches it by its address, such as a QR code in the apartment. Anyone
  with the address can read it, so no door's or key box's code is written on a page.
- **Indexed:** the home page, the apartments' pages and the public pages, each with its description,
  a canonical link, its alternates in both languages and `x-default`, and a link preview. The home
  page describes the business, by the site's name with the contact's as its legal name, and an
  apartment's page the apartment, as a vacation rental where it has all Google asks for
  ([`content.md`](content.md)), as schema.org data whose pictures start with the link preview and
  its 1:1 and 4:3 crops for a search result. The booking step, the confirmation, an unlisted page
  and a missing one carry `noindex`. `/sitemap.xml` lists the indexed pages in both languages, the
  home page and the apartments' pages with the current season's first day as `lastmod`: they show
  its pictures from that day. The pages rendered once at build time get no date, and nor does any
  page of a site with one season. `/robots.txt` names the sitemap and keeps no one out: a deployment
  that is not `INDEXED` keeps search engines out by its `X-Robots-Tag` header, which a crawler kept
  out by `robots.txt` would never read.
- **A guide** is a content page: one for every apartment is a page of the site, one that differs by
  apartment is a page of each. A part every guide shares, such as how waste is sorted, is written
  into each one's file. The FAQ is one page for all apartments.
- **A printed address stays:** a page a QR code points to, such as the FAQ or a guide, keeps its
  address once the code is printed.
- **The rental terms** are the business's own conditions for a stay: payment, cancellation and the
  house's rules. Who receives a guest's data (Beds24, the payment provider) is said on the privacy
  page.

## Header

Sticky on every page. From 64rem, with a pointer that hovers, its items stand in one line; below,
and on a touch screen, all but the wordmark and the season switch fold into a sheet.

- **The wordmark,** linking to the home page.
- **Links to the home page's sections:** free weeks, apartments, where it is. On another page they
  lead to the home page and its section.
- **The apartments entry opens a menu:** the section on the home page first, then each apartment's
  page.
- **The content pages `site.json` lists in `header`,** after them, in their order. The demo's: the
  company page and the FAQ. The page shown is marked as the current one.
- **The language switch,** a globe with the language's code ("EN"), and its name ("English") from
  72rem. Its menu ticks the page's language and leads to the same page in the other one. Its name
  for a screen reader is "Language: English".
- **The season switch,** if the deployment has more than one season.

## Footer

On every page:

- Contact: the business's name, address, telephone number and e-mail address.
- The links `site.json` lists in `footer`, in their order. The demo's: parking, the imprint, the
  privacy page, the terms and the picture credits. A page the header links to is not repeated here.

## Home page

Top to bottom. Each section other than the hero has an anchor that the header links to. Who the
business is, is told on the company page, which the header lists in the demo.

<!-- prettier-ignore -->
| Section | German anchor | English anchor |
|---|---|---|
| Hero | | |
| Free weeks | `#freie-wochen` | `#free-weeks` |
| The apartments | `#wohnungen` | `#apartments` |
| Where it is | `#lage` | `#location` |

1. **Hero:** a season photo edge to edge, a headline that says what and where, three features with
   icons, and a button to the free weeks. It fills the first screen, with the header over its top.
2. **Free weeks:** the list of one dated season ("Winter 2026/27") with a price per apartment, and
   buttons to the previous and the next season where there is one. Where the season names its main
   weeks, the list opens on them, with a button above to the weeks before and one below to the weeks
   after; it shows every week when none of the main weeks is free. The list's season and the
   header's season switch are one state: changing either changes the list and the theme.
3. **The apartments:** a teaser each, with a link to the apartment's page and a link to its free
   weeks in the list.
4. **Where it is:** a map with marked places, and the same places as a list.

An apartment's page ends with the same map, under the same anchor, with that apartment alone and
always chosen: its routes drawn and their distances in the list. Its address in the facts below the
name leads there.

## Layout rules

- **Height:** every section other than the hero is as tall as its content.
- **Width:** the hero and the map run edge to edge up to a maximum width; text and the list of free
  weeks sit in a centred column.
- **Jumps:** a jump from the header's links lands below the sticky header, not under it.
- **Scrolling:** no scroll snapping.
