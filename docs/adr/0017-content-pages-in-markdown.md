# ADR 17: Content pages are Markdown files, turned into HTML by the content build

Status: accepted, 2026-11-24. Group: stack.

## Context

Besides its own pages (home, apartments, booking step, confirmation, picture credits), a site has
text pages: who the business is, the FAQ, the imprint, the privacy page, the rental terms, guest
guides ([issue 307](https://github.com/vik-koch/beds24-direct-booking/issues/307)). What weighs on
the choice:

- **Which pages a site has differs:** a country asks for its own legal pages, and a business writes
  the guides it needs. A deployment should add a page without a change to the code.
- **The texts are long and structured:** headings, lists, links, a table of cancellation fees,
  questions that fold open. The demo's texts file holds short strings only.
- **They are written and reviewed as files:** in the deployment's repository, with GitHub's preview
  or any editor, and read as diffs in a pull request. A visual editor's HTML export brings the
  styling and nesting [ADR 11](0011-rich-text-sanitised-on-the-server.md) has to strip from Beds24's
  texts.
- **The content checks stop the build** with the file and the key named, and pages without listings
  are prerendered.

## Decision

1. **One Markdown file per page and language,** `pages/<key>.<tag>.md`. `site.json` lists the keys
   in `pages`, and the footer's links in `footer`; each texts file gives each page its address in
   `paths` and its link text in `pages`. The page's title is the `#` heading the file opens with.
   Amended on 2026-12-03 (#360): a texts file holds only the wording of what the application
   defines, so the page's file opens with its address part and its description as YAML lines between
   `---`, which the content build reads itself (`key: value`, wrapped and quoted as prettier writes
   them) rather than through a YAML library; a link says the page's title, unless the header's or
   the footer's entry in `site.json` gives its own text.
2. **The content build turns each file into HTML** with [marked](https://marked.js.org/) (MIT, no
   dependencies of its own), a dev dependency, and writes one module per page and language. A page's
   route loads its own module, as the texts are loaded, so neither the parser nor another page's
   text reaches the browser.
3. **What a page would not style is refused, not dropped:** headings, paragraphs, lists, quotes,
   rules, links to `http`, `https`, `mailto`, `tel`, the site's own paths and an `id` on the page,
   tables, `<details>` with its `<summary>` and an `id`, and pictures from `pictures/` with an
   alternative text, each alone in its paragraph or in a link there. Anything else stops the build
   with the file and the reason. The files are the deployment's own, so a mistake is fixed where it
   was made. **A picture is shown across the column, or at the `width` its `<img>` gives,** from 48
   to 720 px, at its own shape, such as a partner's logo. Amended on 2026-11-25 (#323): a logo
   across the column is blown up, and its size belongs to the content, as on GitHub.
4. **One component shows every content page,** with the description's typography from
   `src/styles.css`. A `<details>` looks like the apartment page's accordion and opens when the
   address names its `id`; a table wider than the column scrolls in a frame of its own.
5. **An apartment may have pages of its own,** listed in its file and written in
   `pages/<slug>/<key>.<tag>.md`, served below its address and prerendered like the site's. **A page
   the site's navigation links is public; any other is unlisted:** `noindex`, reached by its
   address, such as a QR code in the apartment. The navigation is the header and the footer for the
   site's pages, and for an apartment's the folds its file adds under "Good to know", each with an
   icon, a title and a short Markdown text per language whose links the build reads: a page a fold
   links to is public, so nothing else has to list it. Unlisted is not secret, so no code to a door
   or a key box goes on a page. Amended on 2026-11-25 (#59): a guide is partly the same everywhere
   and partly one apartment's, and some help a guest at the apartment but are no use to a visitor
   choosing one.
6. **A page may end with a map of places of its own** (#325), such as the nearest car parks or the
   bins, listed in a file beside the page, `<key>.map.json`, written as `site.json`'s map's places.
   It is the home map with these places instead of `site.json`'s: on an apartment's page it walks
   from that apartment, on a site page from the one the visitor chooses. The routes come from the
   same script and weekly workflow as the home map's, so the places lie in its box. **One map, after
   the text:** the sidecar alone says a page has one, and the Markdown needs no marker. Added on
   2026-11-25: a guide about parking or waste is clearest with the way from the apartment drawn on
   the map the site already has. Amended on 2026-11-26 (PR 336): both maps' places have one shape,
   with their names and season texts per language and their waypoints by apartment, so a page's
   place takes waypoints too. Amended on 2026-11-26 (#338): the sidecar names the map's title per
   language, which heads it as the apartment page's location heading does, rather than the
   Markdown's last section; a map with one place opens with it chosen.

## Options

<!-- prettier-ignore -->
| Option | For | Against | Result |
|---|---|---|---|
| Markdown, converted with marked | Plain text that GitHub previews; readable diffs; no dependencies of its own; GFM tables; HTML blocks such as `<details>` pass through | One more package in the build | Chosen. |
| Markdown, converted with markdown-it | Strict CommonMark, plugins for heading ids and attributes | Six dependencies of its own | Rejected. |
| HTML files, sanitised like Beds24's texts | No parser | Harder to write and review; an editor's export brings styling to strip, and stripping hides the mistake | Rejected. |
| Texts in the texts files' JSON | No new file kind | Long texts with structure as JSON strings; no preview | Rejected. |
| An apartment's pages as site pages with the slug in their key, such as `zirbe-heating` | No new kind of page | The address does not say which apartment; the apartment page cannot find its own | Rejected (#59). |
| An apartment's public pages listed in its file and shown as link rows under "Good to know" | No text to write | A row that leaves the page among rows that fold open; no word around the link; the list and the links can disagree | Rejected (#59, PR 327). |
| Public pages listed in its file beside the folds that link them | Indexing said in one place | Says twice what the links already say; the build must check that both agree | Rejected (#59). |
| Unlisted pages behind a code or a booking's token | A guide only guests read | A login or a link per booking, for text that holds nothing secret | Rejected (#59). |
| A page's map marked in the Markdown, such as a line of `:map:`, and placed there | The map beside the section it belongs to | A late-loading block splits the page's text; `:map:` is also a Lucide icon's name, which a heading's shortcode takes | Rejected (#325). |
| A route's waypoints in the apartment's file, by the place's key | The apartment's points beside it | A page's place may share its key with one of `site.json`'s, as the demo's `schattberg`; an apartment's file would name other files' places | Rejected (PR 336). |
| A place's texts in the texts files, by its key | Words beside the other wording | A page's places named apart from its sidecar, under the page's key too | Rejected (PR 336). |
| A page's places as tile kinds, such as `recycling`, which give the icon and its group's colour | The tiles' own icons and colours | Pins unlike the home map's places, which name a Lucide icon | Rejected (#325). |
| A headless CMS | Editing in a browser | A service, accounts and a data flow for a few pages; the brief has no content editor in phase 1 | Rejected. |

## Consequences

- **A page a deployment adds** is a key in `site.json` and its files, which hold its address and its
  description; the routes, the prerendering and the language switch follow from them (since #360;
  before, its address and link text were in each texts file).
- **Markdown inside an HTML block needs a blank line before it,** as CommonMark has it. The build
  names text that stays bare, such as an answer written right after `<summary>`.
- **An apartment's page** has its own address part, which two apartments may give differently (since
  #360; before, every apartment that listed the key shared it), and a key is a site page's or the
  apartments', not both.
- **A page's address is fixed once a QR code prints it.**
- **A new element** is added to the list in `scripts/content.mjs` together with its style.
