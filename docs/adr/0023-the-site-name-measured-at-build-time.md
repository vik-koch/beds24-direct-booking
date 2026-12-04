# ADR 23: The site's name is measured in the theme's font at build time, with fontkit

Status: accepted, 2026-12-04. Group: stack.

## Context

The header's wordmark takes the room the season switch, the menu and, from 64rem, the links leave
it, and shrinks from 24 px where the name would not fit. CSS cannot measure text, so the size came
from the name's length at an assumed 0.55em a character: wide enough for most names, and so wider
than most. The demo's name was taken for 6.05em and is 4.81em, and shrank where it fitted.

Merging the 24rem breakpoint into 22.5rem shows the season's name beside the wordmark from 360 px,
where the header leaves the name about 89 px. With the guess, the demo's name would be 14.7 px
there; a 15-character name, the old limit, 10 px.

## Decision

1. **The content build measures the name** in the first `.woff2` file `theme.css` names, at
   `--font-weight-medium` where the font is variable, less the wordmark's 0.01em tracking a
   character, with [fontkit](https://github.com/foliojs/fontkit) (MIT, a dev dependency: the build
   only). The width in em reaches the header as `--name-width`.
2. **A theme without a font file** has its name counted at 0.55em a character, as before: the build
   cannot read the visitor's system font.
3. **The header leaves 8% beside the width** for a fallback font while the theme's loads, such as
   Arial, which is up to 7.4% wider than Jost in the names measured.
4. **The name's limit is its width:** at most 5.5em, which keeps it near 15 px at 360 px with the
   demo's season names, in place of 15 characters.

## Options

<!-- prettier-ignore -->
| Option | For | Against | Result |
|---|---|---|---|
| fontkit at build time | Reads WOFF2 and variable fonts, shapes with kerning; six packages, build only. | A dependency for one number. | Chosen. |
| opentype.js | Smaller, widely used. | Unchecked: WOFF2 and variable fonts are thought to need more code. Not tried. | Rejected. |
| harfbuzzjs | The shaper browsers use. | WebAssembly, more than one width needs; unchecked whether it reads WOFF2. Not tried. | Rejected. |
| A browser in the build | Measures exactly what a browser draws. | A browser in every build and deployment image. | Rejected. |
| The name as an SVG made at build time | The drawing has a known width. | Loses the font's hinting at small sizes, and is no text to select or for search engines; outlines of a variable font need the same library. | Rejected. |
| The guess per character, kept | No dependency. | 360 px would shrink the demo's name to 14.7 px. | Rejected. |

## What this rests on

- **Verified by the e2e suite in Chromium:** the demo's name as drawn at 24 px is within 1% of the
  build's width on each page and season (4.808em measured).
- **Verified on 2026-12-04:** fontkit 2.0.4 fails to lay out text in the demo's variable WOFF2 after
  setting its weight; 3.0.0 does it.
- **Measured in Chromium:** Jost against Arial, Roboto and DejaVu Sans at weight 500, for the
  margin. DejaVu Sans, a Linux desktop's system font, is up to 14% wider: where the name is shrunk
  to fit, it may overlap its neighbour while the theme's font loads.
- **Not tried:** Safari's San Francisco as the fallback font.

## Consequences

- A deployment that changes its font or weight changes its name's size with the next build, and a
  name too wide for the new font fails the build.
- A theme's static font is measured at its own weight, which is not checked against
  `--font-weight-medium`.
