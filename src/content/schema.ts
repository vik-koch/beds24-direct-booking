import { z } from 'zod';
import { contactParts, inSeason, letters, seasonNames, type SeasonName } from './names.ts';

export { lucideName, seasonNames, type SeasonName } from './names.ts';

const segment = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
// `#top` is the page's top, where the site name leads on the home page; the other names are the
// pages' own ids, which an anchor of the same name would lead to instead.
const taken = [
  'top',
  'content',
  'booking',
  'booking-title',
  'booking-season',
  'ages-missing',
  'description',
  'amenities',
  'map-more',
];
export const anchor = segment.refine(
  (value) => !taken.includes(value) && !/^(month-|child-\d+$)/.test(value),
  'taken by the pages: top, an id they hold, month-… or child-<number>',
);
const text = z.string().refine((value) => value.trim() !== '', 'empty or only spaces');

// A link within the site is a path from its root, which carries the visitor's choices; any
// other is a full https address.
const href = z.union([
  z.string().regex(/^\/(?!\/)/, 'a path from the root'),
  z.url({ protocol: /^https$/, hostname: z.regexes.domain }),
]);

// A booking form's field: its label, and its error when it is left empty.
const field = z.strictObject({ label: text, missing: text });
// One whose answer has a form: its error too when the answer lacks it.
const formed = field.extend({ invalid: text });
// A page of one message: its heading and its text.
const message = z.strictObject({ title: text, text });
// A paid booking's message, whose text may also be a list of paragraphs.
const paidMessage = z.strictObject({ title: text, text: z.union([text, z.array(text).min(1)]) });

// What a search result and a link's preview say of a page.
const description = text.refine((value) => letters(value) <= 160, 'at most 160 characters');

const unique = <T>(list: T[], key: (item: T) => unknown) =>
  new Set(list.map(key)).size === list.length;

// A BCP 47 tag in its canonical form, such as de-AT or en-GB.
const tag = z.string().refine((value) => {
  try {
    return Intl.getCanonicalLocales(value)[0] === value;
  } catch {
    return false;
  }
}, 'not a language tag in its canonical form, such as de-AT');

// The address prefix: the tag's language, de for de-AT.
export const prefix = (value: string) => new Intl.Locale(value).language;

// An ISO 3166-1 alpha-2 code, such as AT, which search engines take and Intl names.
const country = z
  .string()
  .refine(
    (value) =>
      /^[A-Z]{2}$/.test(value) &&
      new Intl.DisplayNames('en', { type: 'region', fallback: 'none' }).of(value) !== undefined,
    'not a known two-letter country code, such as AT',
  );

// A day of the year as MM-DD, 29 February included: main weeks may end on it.
const anyDay = z
  .string()
  .regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'not a day as MM-DD')
  .refine((value) => {
    const [month, date] = value.split('-').map(Number);
    return date <= new Date(Date.UTC(2024, month, 0)).getUTCDate();
  }, 'not a day of the year');
// A season would start on 29 February only in leap years.
const day = anyDay.refine((value) => value !== '02-29', 'not a day of every year');

// What was done to a credited picture; each language's texts name them.
const changeNames = ['cropped', 'scaled'] as const;

// An SVG file, such as the browser tab's icon while the season is shown.
const svg = z.string().regex(/^pictures\/[\w.-]+\.svg$/, 'not an SVG file in pictures/');

// A file in the content folder's pictures/, and who to credit for it.
const picture = z.strictObject({
  file: z.string().regex(/^pictures\/[\w.-]+$/, 'not a file in pictures/'),
  credit: z
    .strictObject({
      title: text,
      author: text,
      source: z.url(),
      licence: z.strictObject({ name: text, url: z.url() }),
      changes: z
        .array(z.enum(changeNames))
        .min(1)
        .refine((list) => unique(list, (change) => change), 'a change is listed twice')
        .optional(),
    })
    .optional(),
});

// A point in degrees, by its keys so that a pair copied from a map app cannot be swapped unnoticed.
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
interface Box {
  west: number;
  south: number;
  east: number;
  north: number;
}
export const inBox = (box: Box, { lat, lon }: { lat: number; lon: number }) =>
  lat >= box.south && lat <= box.north && lon >= box.west && lon <= box.east;

// The tiles' grid ends at 85° of latitude and at 180° east, which is its first column again.
const boxLatitude = z.number().min(-85).max(85);
const boxLongitude = z.number().min(-180).lt(180);
// A span of 0.1° given in decimals, such as 47.3 to 47.4, comes out a hair above it.
const span = 0.1 + 1e-9;

// A place a map marks, with a Lucide icon for its kind, shown always or only behind the switch for
// more places, and its name and a text for each season in each of the site's languages by tag. A
// route to it goes through the points given by the apartment's slug, in their order.
const place = z.strictObject({
  key: segment,
  icon: segment,
  lat: latitude,
  lon: longitude,
  more: z.literal(true).optional(),
  name: z.record(z.string(), text),
  winter: z.record(z.string(), text).optional(),
  summer: z.record(z.string(), text).optional(),
  via: z
    .record(segment, z.array(z.strictObject({ lat: latitude, lon: longitude })).min(1))
    .optional(),
});
const places = z
  .array(place)
  .min(1, 'at least one place')
  .max(10, 'at most ten places')
  .refine((list) => unique(list, (p) => p.key), 'a place key is listed twice')
  .refine((list) => list.some((p) => !p.more), 'every place behind more: the list would be empty');

// The map: the box its tiles cover and its places.
const map = z
  .strictObject({
    box: z
      .strictObject({
        west: boxLongitude,
        south: boxLatitude,
        east: boxLongitude,
        north: boxLatitude,
      })
      .refine((b) => b.west < b.east && b.south < b.north, 'west and south below east and north')
      .refine((b) => b.east - b.west <= span && b.north - b.south <= span, 'at most 0.1° each way'),
    places,
  })
  .superRefine(({ box, places }, context) =>
    places.forEach((place, index) => {
      if (!inBox(box, place))
        context.addIssue({ code: 'custom', path: ['places', index], message: 'outside the box' });
    }),
  );

// A content page's map, after its text: its heading by language tag, and the places it marks, as
// site.json's map's.
export const pageMapSchema = z.strictObject({ title: z.record(z.string(), text), places });

// A season's hero photo, with its alternative text in each of the site's languages by tag.
const hero = picture.extend({ alt: z.record(z.string(), text) });

// The lines a content page's file opens with, between --- lines: its address part and its
// description, which every page the header, the footer or a fold links to needs.
export const pageHeadSchema = z.strictObject({
  path: segment,
  description: description.optional(),
});

// With two seasons each starts on its day and lasts until the other starts; a single season
// covers the year and has no start. Main weeks, by arrival day, are what the free-weeks list
// opens on.
const season = z.strictObject({
  start: day.optional(),
  main: z.strictObject({ from: anyDay, to: anyDay }).optional(),
  hero,
  icon: svg,
});
const seasons = z
  .strictObject(
    { winter: season.optional(), summer: season.optional() },
    {
      error: (issue) =>
        issue.code === 'unrecognized_keys' ? 'only winter and summer, one or both' : undefined,
    },
  )
  .superRefine((value, context) => {
    const listed = seasonNames.filter((name) => value[name]);
    if (listed.length === 0) context.addIssue({ code: 'custom', message: 'no season is listed' });
    for (const name of listed) {
      const { start, main } = value[name]!;
      const end = value[listed.find((other) => other !== name)!]?.start;
      if (listed.length === 2 && !start)
        context.addIssue({
          code: 'custom',
          path: [name, 'start'],
          message: 'two seasons need a start each',
        });
      if (listed.length === 1 && (start || main))
        context.addIssue({
          code: 'custom',
          path: [name, start ? 'start' : 'main'],
          message: start
            ? 'a single season covers the year and has no start'
            : 'a single season has no main weeks',
        });
      if (!main || !start || !end) continue;
      const [from, to, next] = [main.from, main.to, end].map((day) => inSeason(day, start));
      if (from > to || to >= next)
        context.addIssue({
          code: 'custom',
          path: [name, 'main'],
          message: 'main weeks run from a day to a later one inside their season',
        });
    }
    if (listed.length === 2 && value.winter?.start === value.summer?.start)
      context.addIssue({
        code: 'custom',
        path: ['summer', 'start'],
        message: 'both seasons start on one day',
      });
  });

// The names of the application's own pages, which a content page cannot take.
export const fixedPages = ['home', 'apartment', 'apartments', 'book', 'confirmation', 'credits'];

const pageKeys = z
  .array(
    segment.refine(
      (key) => !fixedPages.includes(key),
      `taken by a page of the site: ${fixedPages.join(', ')}`,
    ),
  )
  .refine((list) => unique(list, (key) => key), 'a page is listed twice');

const links = z
  .array(z.union([segment, z.strictObject({ page: segment, link: z.record(z.string(), text) })]))
  .refine(
    (list) => unique(list, (entry) => (typeof entry === 'string' ? entry : entry.page)),
    'a page is listed twice',
  );

// The limits docs/content.md lists, each with its reason there.
export const siteSchema = z.strictObject({
  name: text,
  // The site's own address, for canonical links, link previews and the sitemap: the pages are
  // prerendered, when no request names the host.
  url: z
    .string()
    .regex(
      /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+$/,
      'not https:// and a host name alone, such as https://example.com',
    ),
  languages: z
    .array(tag)
    .length(2, 'exactly two languages')
    // Runs on invalid tags too, which the tag check reports.
    .refine(
      (list) => unique(list, (value) => value.split('-')[0].toLowerCase()),
      'two languages would share one address prefix',
    ),
  // Each slug names a file of its own, apartments/<slug>.json; the order is the site's.
  apartments: z
    .array(segment)
    .min(1, 'at least one apartment')
    .max(4, 'at most four apartments')
    .refine((list) => unique(list, (slug) => slug), 'an apartment slug is listed twice'),
  seasons,
  // The hero's features, in their order, each with a Lucide icon by its name on lucide.dev, which
  // the content script checks exists, and its text in each of the site's languages by tag.
  features: z
    .array(z.strictObject({ icon: segment, text: z.record(z.string(), text) }))
    .max(5, 'at most five features'),
  // The apartment page's features: Beds24's codes sorted into areas, each with its name in each of
  // the site's languages by tag and a Lucide icon, in their order, or a code standing alone with
  // its own icon. Each language's texts label the codes. A code listed nowhere is not shown.
  amenities: z
    .array(
      z.union([
        z.strictObject({ code: text, icon: segment }),
        z.strictObject({
          name: z.record(z.string(), text),
          icon: segment,
          codes: z.array(text).min(1),
        }),
      ]),
    )
    .refine(
      (list) =>
        unique(
          list.flatMap((entry) => ('code' in entry ? [entry.code] : entry.codes)),
          (code) => code,
        ),
      'a code is listed twice',
    ),
  // The rooms the apartment page names, by the code that opens a Beds24 room group, such as
  // BEDROOM, each with a Lucide icon. Each language's texts name them. A group whose code is
  // listed nowhere is not a room: its codes count as amenities.
  rooms: z
    .array(z.strictObject({ code: text, icon: segment }))
    .refine((list) => unique(list, (room) => room.code), 'a room code is listed twice'),
  // The business's details, which search engines read too, with the address Google requires; the
  // footer shows those `footer` names, or all of them without it, and no contact with none: a
  // site may give its details on its imprint page instead.
  contact: z
    .strictObject({
      name: text.optional(),
      // The footer writes it as three lines: the street, the postal code before the place, and
      // the country's name in the page's language.
      address: z.strictObject({ street: text, postalCode: text, locality: text, country }),
      phone: text.optional(),
      email: z.email().optional(),
      footer: z
        .array(z.enum(contactParts))
        .refine((list) => unique(list, (part) => part), 'a part is listed twice')
        .optional(),
    })
    .refine(
      ({ footer = [], ...value }) => footer.every((part) => part in value),
      'footer names a part the contact does not give',
    ),
  map: map.optional(),
  // A child younger than `under` is a baby: no guest of an apartment's and not taxed, and at most
  // `most` babies come along, unless an apartment sets its own. Without it every child counts.
  babies: z
    .strictObject({ under: z.number().int().min(1).max(17), most: z.number().int().min(0).max(9) })
    .optional(),
  // Who to credit for a picture the content pages show, once for every language; a page's
  // Markdown gives its alternative text.
  pictures: z
    .array(picture.required({ credit: true }))
    .refine((list) => unique(list, (entry) => entry.file), 'a picture is listed twice')
    .optional(),
  // The content pages, each with a file per language in pages/; the header's links after its own,
  // in their order, to content pages; and the footer's links in their order: content pages or the
  // picture credits. A link says its page's title, or its own text in a language it gives one.
  pages: pageKeys,
  header: links.max(2, 'at most two pages'),
  footer: links,
});

// An apartment's floor plan: an SVG drawing in pictures/, its alternative text in each of the
// site's languages by tag, and the zones a visitor chooses on it. A zone has its name in each
// language, its polygon's corners and the point its name is centred on, each as [x, y] in the
// drawing's coordinates; the content script checks the drawing, the languages and the points.
const point = z.tuple([z.number(), z.number()]);
const plan = z.strictObject({
  file: svg,
  alt: z.record(z.string(), text),
  zones: z
    .array(
      z.strictObject({
        key: segment,
        name: z.record(z.string(), text),
        points: z.array(point).min(3, 'at least three points'),
        label: point,
      }),
    )
    .min(1, 'at least one zone')
    .refine((list) => unique(list, (zone) => zone.key), 'a zone key is listed twice'),
});

// An apartment's pictures in their order: a file in the content folder's pictures/ or an https
// address, such as a Beds24 picture's, and its alternative text in each of the site's languages
// by tag; the content script checks the languages and converts the pictures. A picture with a
// season shows in that season only; each season's gallery is the list without the other's. A
// picture names the plan's zones it shows.
export const apartmentSchema = z.strictObject({
  roomId: z.number().int(),
  // Where a guest leaves the house; given with a map and only then.
  lat: latitude.optional(),
  lon: longitude.optional(),
  // Its name on the map left of its pin, for one that would cover a neighbour's.
  mapLabel: z.literal('left').optional(),
  name: text.refine((value) => letters(value) <= 20, 'at most 20 characters'),
  // The babies it takes, where not as many as site.json's `babies` says: 0 for none.
  babies: z.number().int().min(0).max(9).optional(),
  // Its babies count towards its guests, as any child.
  countsBabies: z.literal(true).optional(),
  pictures: z
    .array(
      z.strictObject({
        file: z
          .string()
          .regex(
            /^(pictures\/[\w.-]+|https:\/\/\S+)$/,
            'not a file in pictures/ or an https address',
          ),
        alt: z.record(z.string(), text),
        // Made by an image model: the page labels it so.
        generated: z.literal(true).optional(),
        season: z.enum(seasonNames).optional(),
        zones: z
          .array(segment)
          .min(1)
          .refine((list) => unique(list, (key) => key), 'a zone is listed twice')
          .optional(),
      }),
    )
    .min(1, 'at least one picture'),
  plan: plan.optional(),
  // Its own content pages, each with a file per language in pages/<slug>/.
  pages: pageKeys.optional(),
  // Its folds under "Good to know" after Beds24's, each with a Lucide icon, and its title and
  // Markdown text in each language by tag. A page a fold links to is public, any other unlisted.
  goodToKnow: z
    .array(
      z.strictObject({
        icon: segment,
        title: z.record(z.string(), text),
        text: z.record(z.string(), text),
      }),
    )
    .optional(),
});

export const textsSchema = z.strictObject({
  skip: text,
  notice: z
    .strictObject({
      text,
      link: z.strictObject({ text, href }).optional(),
    })
    .optional(),
  nav: z.strictObject({
    label: text,
    allApartments: text,
    language: text,
    menu: text,
    close: text,
  }),
  // The names of the seasons site.json lists, and no other; the content script checks it.
  seasons: z.strictObject({ label: text, winter: text.optional(), summer: text.optional() }),
  // The application's pages: each one's title, its address part and what a search result says of
  // it, as far as it has them. An apartment's description is the headline Beds24 holds.
  home: z.strictObject({ title: text, description }),
  hero: z.strictObject({
    lead: text,
    button: text,
  }),
  credits: z.strictObject({
    title: text,
    path: segment,
    // Where the footer links to the page.
    description: description.optional(),
    lead: text,
    author: text,
    licence: text,
    none: text,
    // The content script checks that each change a credit lists is named here.
    changes: z.strictObject({ cropped: text.optional(), scaled: text.optional() }).optional(),
  }),
  // The free-weeks list. {season}, {count}, {amount}, {guests} and {price} are filled in by the
  // page.
  // The home page's sections: each one's heading, also its link in the header, and its anchor.
  weeks: z.strictObject({
    title: text,
    anchor,
    week: text,
    guests: z.strictObject({ one: text, other: text }),
    size: z.strictObject({ shown: text, spoken: text }),
    taken: text,
    // In a bar, in place of the price: a chosen week of an apartment too small for the guests.
    small: text,
    // Why an apartment is too small for the guests: too many of them ({guests}), no room for a
    // baby, or for no more than {count} babies.
    tooSmall: z.strictObject({
      guests: text.refine((value) => value.split('{guests}').length === 2, 'needs {guests} once'),
      baby: text,
      babies: z.strictObject({ one: text, other: text }),
    }),
    // In a bar, in place of the price: a chosen week booked or passed since.
    gone: text,
    apartment: text,
    next: text,
    current: text,
    // A button that shows the weeks before or after a season's main weeks: {months} is filled in.
    more: text.refine((value) => value.split('{months}').length === 2, 'needs {months} once'),
    notOpen: text,
    // Its first sentence alone, for the home page's cards.
    notOpenShort: text,
    full: text,
    unavailable: text,
    note: text,
    tax: z.strictObject({ night: text, stay: text }),
    clear: text,
  }),
  apartments: z.strictObject({ title: text, anchor }),
  // The apartment page. {count}, {from}, {until} and {number} are filled in by the page.
  apartment: z.strictObject({
    path: segment,
    guests: z.strictObject({ one: text, other: text }),
    bedrooms: z.strictObject({ one: text, other: text }),
    more: text,
    rooms: text,
    features: text,
    allFeatures: text,
    goodToKnow: text,
    times: text,
    // By the bounds Beds24 sets: both, only the start or only the end.
    checkIn: z.strictObject({ both: text, from: text, until: text }),
    checkOut: text,
    houseRules: text,
    // The registration number Beds24 holds for the property, in the facts line.
    permit: text.refine((value) => value.split('{number}').length === 2, 'needs {number} once'),
    unavailable: text,
    generated: text,
  }),
  // The apartment page's booking panel. {season}, {price}, {stay}, {guests}, {nights}, {amount},
  // {count}, {name} and {n} are filled in by the page.
  panel: z.strictObject({
    title: text,
    views: z.strictObject({ label: text, list: text, calendar: text }),
    previous: text,
    next: text,
    guests: text,
    adults: z.strictObject({ label: text, one: text, other: text }),
    children: text,
    // A child's age select: its accessible name ({n} counts from 1), its text before an age is
    // chosen, and the error once the visitor goes on without one.
    age: z.strictObject({
      label: text.refine((value) => value.split('{n}').length === 2, 'needs {n} once'),
      placeholder: text,
      missing: text,
    }),
    from: text,
    tax: z.strictObject({ night: text, stay: text }),
    total: text,
    book: text,
    choose: text,
    bar: z.strictObject({ choose: text, book: text }),
  }),
  // The pictures' mosaic and viewer; {index} counts from 1. With a floor plan: its name, on its
  // cell and its view, and the photos' view.
  gallery: z.strictObject({
    name: text,
    position: text,
    previous: text,
    next: text,
    more: z.strictObject({ one: text, other: text }),
    plan: text,
    photos: text,
  }),
  // The wording of Beds24's own codes, which site.json picks: the names of the rooms it lists, and
  // the labels of the amenities' codes and the beds' and fittings' in a room.
  amenities: z.strictObject({
    codes: z.record(text, text),
    rooms: z.record(text, text),
  }),
  // The map's wording: the location section's heading and anchor, which the header links to too,
  // the panel's, and MapLibre's own (its title, controls and the hints shown when a scroll or one
  // finger would move the map).
  map: z
    .strictObject({
      title: text,
      anchor,
      label: text,
      from: text,
      more: text,
      zoomIn: text,
      zoomOut: text,
      reset: text,
      attribution: text,
      report: text.refine((value) => letters(value) <= 32, 'at most 32 characters'),
      gestures: z.strictObject({ windows: text, mac: text, touch: text }),
    })
    .optional(),
  // The booking step: the stay and the booking form. {apartment}, {count}, {question} and {link}
  // are filled in by the page.
  book: z.strictObject({
    title: text,
    path: segment,
    children: z.strictObject({ one: text, other: text }),
    babies: z.strictObject({ one: text, other: text }),
    // A stay the step cannot book, each a heading and a text: an address of no bookable week, a
    // week no longer free, and below, an apartment that takes no booking on the site or a Beds24
    // that cannot be reached.
    invalid: message,
    taken: message,
    // The heading where a child's age is missing, and the text below the heading that says why an
    // apartment is too small.
    ageMissing: text,
    tooSmall: text,
    // Above the form, after a post that booked nothing: Beds24 or Stripe failed, too many posts
    // came from one address within the hour, or the server refused an answer the form took.
    failed: z.strictObject({ busy: text, limit: text, answers: text }),
    unavailable: message,
    // The button that tries the way back from Stripe Checkout again, where it failed.
    retry: text,
    back: text,
    // Beside an optional field's label.
    optional: text,
    // A dropdown's first entry, before anything is chosen.
    choose: text,
    // Beds24's guest fields, each asked where the property's booking questions ask it. The form
    // always asks the names and the e-mail; another without its texts cannot be asked (ADR 19).
    fields: z.strictObject({
      title: field.optional(),
      firstName: formed,
      lastName: formed,
      email: formed,
      phone: formed.optional(),
      mobile: formed.optional(),
      fax: formed.optional(),
      company: field.optional(),
      address: field.optional(),
      city: field.optional(),
      state: field.optional(),
      postcode: field.optional(),
      countryText: field.optional(),
      countrySelect: field.optional(),
      arrivalTime: field.optional(),
      comments: field.optional(),
    }),
    // The errors of the property's own questions, which Beds24 words.
    custom: z.strictObject({ missing: text, choose: text, tick: text }),
    // The summary: the arrival's and the departure's day, each with the hours Beds24 sets
    // ({from}, {until}), and the week's rent and tourist tax as two lines of the total.
    arrival: text,
    departure: text,
    times: z.strictObject({ both: text, from: text, until: text }),
    rent: text,
    tax: text,
    // The invoice's lines, which Beds24's confirmation and Stripe's page show as they are: the
    // rent of the {apartment} for its {stay}, arrival to departure, the tourist tax, whose count
    // says per how many adults and nights, and the payment, which only Beds24's shows.
    lines: z.strictObject({ rent: text, tax: text, payment: text }),
    // A line beside the button with the rental terms linked in place of {link}.
    terms: z.strictObject({
      text: text.refine((value) => value.split('{link}').length === 2, 'needs {link} once'),
      link: z.strictObject({ text, href }),
    }),
    submit: text,
  }),
  // The return from Stripe Checkout: a booking paid and confirmed; one paid but not yet recorded
  // in Beds24, which the server retries on a reload; an address that proves no paid booking; and
  // Stripe out of reach. Below the stay, the amount paid and Beds24's {number} of the booking.
  confirmation: z.strictObject({
    title: text,
    path: segment,
    confirmed: paidMessage,
    pending: paidMessage,
    unknown: message,
    unreachable: message,
    paid: text,
    number: text.refine((value) => value.split('{number}').length === 2, 'needs {number} once'),
    home: text,
  }),
  notFound: message.extend({ home: text }),
  footer: z.strictObject({ label: text, contact: text, more: text }),
});

export type Texts = z.infer<typeof textsSchema>;

// A language as the application uses it: its tag, its address prefix, its own name,
// each page's address part by its key (an apartment's own page's as <slug>/<key>; apartments for
// an apartment's), each home-page section's anchor by its key, and the text of each link the
// header and the footer show.
export type Language = { tag: string; code: string; name: string } & {
  paths: Record<string, string> & {
    apartments: string;
    book: string;
    confirmation: string;
    credits: string;
  };
  anchors: Record<string, string>;
  links: Record<string, string>;
};
// A converted picture: its alternative text by address prefix, the size of its widest file, and
// each file by its width, narrowest first.
export interface Picture {
  alt: Record<string, string>;
  generated?: true;
  season?: SeasonName;
  zones?: string[];
  width: number;
  height: number;
  sources: { width: number; url: string }[];
}
type Files = Pick<Picture, 'width' | 'height' | 'sources'>;
type Seasons = z.infer<typeof siteSchema>['seasons'];
// A season's hero photo as converted files, its centre crop of 3:4 too unless it is that narrow,
// its previews' addresses (the link preview first, then its 1:1 and 4:3 crops), and its credit.
type Hero = Files & {
  alt: Record<string, string>;
  portrait?: Files;
  previews: string[];
  credit?: NonNullable<Seasons['winter']>['hero']['credit'];
};
// A floor plan as the page draws it: its file's address, its viewBox as [x, y, width, height],
// and its texts by address prefix.
export interface Plan {
  url: string;
  viewBox: [number, number, number, number];
  alt: Record<string, string>;
  zones: {
    key: string;
    name: Record<string, string>;
    points: [number, number][];
    label: [number, number];
  }[];
}
// A place as a map marks it: its texts by address prefix, and behind the switch for more places
// or not.
export interface Place {
  key: string;
  icon: string;
  lat: number;
  lon: number;
  more?: true;
  name: Record<string, string>;
  winter?: Record<string, string>;
  summer?: Record<string, string>;
}
// A content page as the page shows it: its title and description, the rest of its file as HTML,
// and its map.
export interface ContentPage {
  title: string;
  description?: string;
  html: string;
  map?: { title: string; places: Place[] };
}
// A fold under "Good to know": its icon's name, its title and its text as HTML by address prefix.
interface Note {
  icon: string;
  title: Record<string, string>;
  html: Record<string, string>;
}
// An apartment as the site shows it; public names its pages that a fold links to, previews its
// previews' addresses per season, as a hero's.
export type Apartment = {
  slug: string;
  pictures: Picture[];
  previews: Partial<Record<SeasonName, string[]>>;
  plan?: Plan;
  goodToKnow: Note[];
  public: string[];
  // Both coordinates are written to five decimals or more.
  precise?: true;
} & Omit<z.infer<typeof apartmentSchema>, 'pictures' | 'plan' | 'goodToKnow'>;
type Map = NonNullable<z.infer<typeof siteSchema>['map']>;
// A walking route as the map draws it: its line as [longitude, latitude] pairs. A route to a
// content page's place names the page, as its key or <slug>/<key>.
export interface Route {
  page?: string;
  apartment: string;
  place: string;
  meters: number;
  line: [number, number][];
}
// An aerial lift as OpenStreetMap tags it: its kind, such as gondola or t-bar, and its local name.
export interface Lift {
  kind: string;
  name?: string;
  line: [number, number][];
}
export type Site = Omit<
  z.infer<typeof siteSchema>,
  'languages' | 'apartments' | 'seasons' | 'map' | 'header' | 'footer'
> & {
  // The pages the header and the footer link to, by their keys.
  header: string[];
  footer: string[];
  // The name's width in em, as the header sets it (content.mjs).
  nameWidth: number;
  // The tiles' address, /map/tiles/<build>, by the Protomaps build they were cut from, and the
  // theme's font file, in which the map writes its labels.
  map?: Omit<Map, 'places'> & { tiles: string; font: string };
  languages: Language[];
  apartments: Apartment[];
  seasons: { [name in keyof Seasons]: Omit<NonNullable<Seasons[name]>, 'hero'> & { hero: Hero } };
};
