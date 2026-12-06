# ADR 21: The children's ages go to Beds24 as an info item, and babies count only where an apartment says so

Status: accepted, 2026-12-01; the babies' item added on 2026-12-02; babies counted per apartment on
2026-12-06. Group: product.

## Context

The guest choice asked for a count of children, with a note in the content that said who counts as a
child and that babies are not counted. Every visitor read the note, and few bring a baby. Asking
each child's age, as Booking.com's search does, lets the site itself count. What weighs on it:

- **Beds24 has no age.** A booking has `numAdult` and `numChild`, and `offers` refuses a stay over
  `maxPeople` in total (see `beds24-findings.md`, Guests). A baby who does not count must not be
  sent in `numChild`, so the host learns of the baby only from what the site writes beside it.
- **The host needs the ages** to prepare beds and a cot, and asks for them today when they are not
  given.
- **Beds24 has no limit for babies or cots.** One apartment takes a cot, another has no room for
  one.

## Decision

1. **Each child has an age, 0 to 17,** chosen on the home page and in the booking panel and carried
   in the address as one `child` per child, empty until chosen. The booking step and the server take
   no stay with a child whose age is not chosen.
2. **A child younger than `babies.under` in `site.json` is a baby:** not counted towards an
   apartment's guests or its tourist tax, and at most `babies.most` come along, or the number an
   apartment's file sets. Without the key every child counts. **An apartment's file may set
   `countsBabies: true`:** there a baby counts towards the guests, for one whose cot takes a bed's
   place, and is still not taxed.
3. **Beds24 gets the counted guests** as today: `numChild` holds the children who count, and in a
   room that asks for no children they go as adults. **The ages, babies' included, go into one info
   item,** code `CHILDREN`, text such as `5, 1`. **A booking with a baby gets a second item,** code
   `BABIES`, text the number of babies, such as `1`: Beds24's auto actions test whether an item is
   there, not what it says, so a host can have the cleaners bring a cot.
4. **Stripe's session metadata keeps the ages** as one value, `ages: "[5,1]"`, never empty, which
   Stripe would take as no key, so the confirmation names the babies apart. A session from before
   keeps its `children` count, read as children whose ages are unknown.

## Options

<!-- prettier-ignore -->
| Option | For | Against | Result |
|---|---|---|---|
| An info item | The host sets nothing up; the site already writes one for the payment. Shown to the host only. | An e-mail shows it only where its template prints the item by name. | Chosen. |
| The booking's `notes` | Shown prominently in the control panel. | A field the host also writes in; the site would have to merge with what is there. | Rejected. |
| A custom booking question set to `internal` | A field of its own, shown only in the control panel. | Each host must set it up, and its number differs per property; the form leaves internal questions out (ADR 19), so the site would need a key naming it. | Rejected. |
| Babies counted in `numChild` | Nothing new. | `offers` refuses a family that fits once the baby is left out. | Rejected. |

## What this rests on

- **Verified on the wire** (2026-12-01, a test room of a real account): a new booking with
  `infoItems: [{ code: "CHILDREN", text: "5, 1" }]` is saved and read back with it, and a later
  update adding the payment's info item keeps it.
- **Verified by the e2e suite:** a booking of Lärche, which counts its babies, reaches the simulator
  with the baby in `numChild` and the `CHILDREN` and `BABIES` items, and its confirmation names the
  baby apart. Until 2026-12-06 the same test showed `numChild` without the baby, for an apartment
  that does not count it.
- **Seen in the control panel** (2026-12-02): the `CHILDREN` item in the booking's Info tab, a real
  booking with a baby carrying `BABIES`, and an auto action's conditions offering an info code,
  without its text. An auto action on `BABIES` is not tried.
- **Verified in Beds24's confirmation** (2026-12-02): `[BOOKINGINFOCODETEXT:BABIES]` and a test of
  `[BOOKINGINFOCODES]` print the baby in the guests' line of `docs/booking-email.html`.

## Consequences

- **A deployment that writes "babies under 2 are not counted"** in its pages sets `babies` to match.
- **A tourist tax that exempts children only up to an age** is not modelled: every child who counts
  is untaxed where the room asks for children, as before. The demo's terms say children under 18.
