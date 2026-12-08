import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import sharp from 'sharp';
import { siteSchema } from '../src/content/schema.ts';
import { readContent, readPage, waypoints, writeContent, writtenPrecisely } from './content.mjs';

// Every folder a test makes, removed when the file's tests are done.
const root = mkdtempSync(join(tmpdir(), 'content-test-'));
after(() => rmSync(root, { recursive: true, force: true }));

// A copy of the demo's content with files changed, each given by its name and then its change: a
// JSON file's value changed in place, a page's Markdown returned changed.
function changed(...edits) {
  const dir = mkdtempSync(join(root, 'content-'));
  cpSync('content/demo', dir, { recursive: true });
  for (let i = 0; i < edits.length; i += 2) {
    const file = join(dir, edits[i]);
    if (file.endsWith('.md')) {
      writeFileSync(file, edits[i + 1](readFileSync(file, 'utf8')));
      continue;
    }
    const value = JSON.parse(readFileSync(file, 'utf8'));
    edits[i + 1](value);
    writeFileSync(file, JSON.stringify(value));
  }
  return dir;
}

// The project's cache, which the content script before the tests has filled with the demo's
// pictures; scripts/pictures.test.mjs converts into empty caches.
const cache = 'node_modules/.cache/pictures';

const bothTexts = (change) => changed('texts.de-AT.json', change, 'texts.en-GB.json', change);
const english = (content) => content.site.languages.find(({ code }) => code === 'en');

test('the demo and the test site are valid', () => {
  assert.deepEqual(Object.keys(readContent('content/demo').texts), ['en', 'de']);
  assert.deepEqual(Object.keys(readContent('e2e/content').texts), ['it', 'nl']);
});

test("the demo's questions have the same ids in both languages", () => {
  const { pages } = readContent('content/demo');
  const ids = (html) => [...html.matchAll(/<details id="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(ids(pages.en.faq.html).length > 0);
  assert.deepEqual(ids(pages.de.faq.html), ids(pages.en.faq.html));
});

test('a key missing in one language is named', () => {
  const dir = changed('texts.en-GB.json', (texts) => delete texts.nav.menu);
  assert.throws(() => readContent(dir), /texts\.en-GB\.json\n {2}nav\.menu/);
});

test('a registration label without its number once is refused', () => {
  for (const label of ['Registration no. {permit}', '{number} / {number}']) {
    const dir = changed('texts.en-GB.json', (texts) => (texts.apartment.permit = label));
    assert.throws(() => readContent(dir), /apartment\.permit[^]*needs \{number\} once/);
  }
});

test("the booking step's terms line links the terms once", () => {
  for (const text of ['Booking means you accept the terms.', '{link} and {link}']) {
    const dir = changed('texts.en-GB.json', (texts) => (texts.book.terms.text = text));
    assert.throws(() => readContent(dir), /book\.terms\.text[^]*needs \{link\} once/);
  }
});

test("a paid booking's text is one paragraph or a list of them, not an empty list", () => {
  const paragraphs = (text) =>
    changed('texts.de-AT.json', (texts) => (texts.confirmation.pending.text = text));
  assert.doesNotThrow(() => readContent(paragraphs(['Thank you.', 'See you soon.'])));
  assert.throws(() => readContent(paragraphs([])), /confirmation\.pending\.text/);
});

test('a key the schema does not know is refused', () => {
  const dir = changed('texts.de-AT.json', (texts) => (texts.nav.extra = 'x'));
  assert.throws(() => readContent(dir), /texts\.de-AT\.json\n {2}nav/);
});

test('a language without its texts file fails', () => {
  const dir = changed('site.json', () => undefined);
  rmSync(join(dir, 'texts.en-GB.json'));
  assert.throws(() => readContent(dir), /texts\.en-GB\.json/);
});

test('a file that is not valid JSON is named', () => {
  for (const file of ['site.json', 'texts.en-GB.json', 'apartments/zirbe.json']) {
    const dir = changed('site.json', () => undefined);
    writeFileSync(join(dir, file), '{ "name": "x", }');
    assert.throws(
      () => readContent(dir),
      new RegExp(`${file.replace('.', '\\.')}\\n {2}\\(file\\): Expected double-quoted`),
    );
  }
});

test("a picture's season is one the site lists, and each season has as many pictures", () => {
  const winter = changed('apartments/zirbe.json', (apartment) => {
    apartment.pictures[0].season = 'winter';
  });
  assert.throws(() => readContent(winter), /zirbe\.json\n {2}pictures: 4 in winter, 2 in summer/);
  const withoutWinter = (texts) => delete texts.seasons.winter;
  const single = changed(
    'site.json',
    (site) => {
      delete site.seasons.winter;
      delete site.seasons.summer.start;
      delete site.seasons.summer.main;
    },
    'texts.de-AT.json',
    withoutWinter,
    'texts.en-GB.json',
    withoutWinter,
  );
  assert.throws(
    () => readContent(single),
    /zirbe\.json\n {2}pictures\.1\.season: a season site\.json does not list/,
  );
});

test('the notice may be left out, in every language', () => {
  const dir = bothTexts((texts) => delete texts.notice);
  assert.equal(readContent(dir).texts.de.notice, undefined);
});

test('a notice links within the site by a path from its root, elsewhere by https', () => {
  for (const href of ['/en/apartments/ahorn', 'https://example.com/a'])
    assert.ok(readContent(bothTexts((texts) => (texts.notice.link = { text: 'More', href }))));
  for (const href of [
    'en/apartments/ahorn',
    '//example.com/a',
    'http://example.com/a',
    'https://',
    'https:///a',
  ])
    assert.throws(
      () => readContent(bothTexts((texts) => (texts.notice.link = { text: 'More', href }))),
      /notice\.link\.href/,
    );
});

test('every language has the keys the first one has, and no others', () => {
  const fewer = changed('texts.de-AT.json', (texts) => delete texts.notice);
  assert.throws(
    () => readContent(fewer),
    /texts\.de-AT\.json\n {2}notice: missing, as texts\.en-GB\.json has it$/,
  );
  const nested = changed('texts.de-AT.json', (texts) => delete texts.credits.changes.cropped);
  assert.throws(
    () => readContent(nested),
    /texts\.de-AT\.json\n {2}credits\.changes\.cropped: missing, as texts\.en-GB\.json has it$/,
  );
  // The notice is visited last, as only the second language has it, and still reported first.
  const both = changed(
    'texts.en-GB.json',
    (texts) => delete texts.notice,
    'texts.de-AT.json',
    (texts) => delete texts.credits.changes.cropped,
  );
  assert.throws(() => readContent(both), /texts\.de-AT\.json\n {2}notice: not in texts\.en-GB/);
  const more = changed(
    'texts.de-AT.json',
    (texts) => (texts.notice.link = { text: 'Mehr', href: '/de' }),
  );
  assert.throws(
    () => readContent(more),
    /texts\.de-AT\.json\n {2}notice\.link: not in texts\.en-GB\.json$/,
  );
});

test('a content folder beyond a limit fails, and the message names the limit', () => {
  const cases = [
    [
      (site) => (site.name = 'Haus am See'),
      /site\.json\n {2}name: 5\.662em wide in the theme's font, at most 5\.5em/,
    ],
    [(site) => (site.languages = ['de-AT', 'en-GB', 'it']), /languages: exactly two languages/],
    [(site) => (site.apartments = []), /apartments: at least one apartment/],
    [(site) => site.apartments.push('d', 'e'), /apartments: at most four apartments/],
    [(site) => site.header.push('terms'), /header: at most two pages/],
    [
      (site) =>
        (site.map.places = Array.from({ length: 11 }, (_, i) => ({
          ...site.map.places[0],
          key: `p${i}`,
        }))),
      /map\.places: at most ten places/,
    ],
  ];
  for (const [change, message] of cases)
    assert.throws(() => readContent(changed('site.json', change)), message);
  assert.throws(
    () => readContent(changed('apartments/zirbe.json', (a) => (a.name = 'x'.repeat(21)))),
    /apartments\/zirbe\.json\n {2}name: at most 20 characters/,
  );
  const at = changed(
    'site.json',
    (site) => {
      site.name = 'Haus Lärche';
      site.apartments.push('d');
      const office = site.map.places.find((place) => place.key === 'tourist-office');
      office.via.d = office.via.zirbe;
    },
    'apartments/zirbe.json',
    (apartment) => (apartment.name = 'x'.repeat(20)),
    // d is a copy of zirbe, so it walks zirbe's routes, also those of its own pages' maps.
    'map/routes.json',
    (routes) =>
      routes.features.push(
        ...routes.features
          .filter((f) => f.properties.apartment === 'zirbe')
          .map(({ properties: { page, ...p }, ...f }) => ({
            ...f,
            properties: {
              ...p,
              ...(page && { page: page.replace('zirbe/', 'd/') }),
              apartment: 'd',
            },
          })),
      ),
  );
  writeFileSync(
    join(at, 'apartments/d.json'),
    readFileSync('content/demo/apartments/zirbe.json', 'utf8'),
  );
  cpSync(join(at, 'pages/zirbe'), join(at, 'pages/d'), { recursive: true });
  assert.equal(readContent(at).site.apartments.length, 4);
  // A letter with its accent as a code point of its own counts once.
  const accent = (count) => 'x'.repeat(count - 1) + 'e\u0301';
  const name = (count) => changed('apartments/zirbe.json', (one) => (one.name = accent(count)));
  assert.equal(readContent(name(20)).site.apartments[0].name, accent(20));
  assert.throws(() => readContent(name(21)), /name: at most 20 characters/);
});

test('each apartment is a file of its own, in the order site.json lists them', () => {
  const { slug, roomId, name } = readContent('content/demo').site.apartments[0];
  assert.deepEqual({ slug, roomId, name }, { slug: 'zirbe', roomId: 9001011, name: 'Zirbe' });
  assert.deepEqual(
    readContent('content/demo').site.apartments.map((a) => a.slug),
    ['zirbe', 'laerche', 'ahorn'],
  );
  const missing = changed('site.json', () => undefined);
  rmSync(join(missing, 'apartments/ahorn.json'));
  assert.throws(
    () => readContent(missing),
    /site\.json\n {2}apartments\.2: apartments\/ahorn\.json does not exist/,
  );
  assert.throws(
    () => readContent(changed('site.json', (site) => site.apartments.pop())),
    /apartments\/ahorn\.json\n {2}\(file\): not an apartment site\.json lists/,
  );
  assert.throws(
    () => readContent(changed('site.json', (site) => site.apartments.push('zirbe'))),
    /site\.json\n {2}apartments: an apartment slug is listed twice/,
  );
  assert.throws(
    () => readContent(changed('apartments/zirbe.json', (a) => (a.roomId = 'x'))),
    /apartments\/zirbe\.json\n {2}roomId/,
  );
  assert.throws(
    () => readContent(changed('apartments/zirbe.json', (a) => (a.slug = 'zirbe'))),
    /apartments\/zirbe\.json\n {2}\(file\): Unrecognized key/,
  );
});

test("a picture has its alternative text in exactly the site's languages", () => {
  const missing = changed('apartments/zirbe.json', (a) => delete a.pictures[1].alt['en-GB']);
  assert.throws(
    () => readContent(missing),
    /apartments\/zirbe\.json\n {2}pictures\.1\.alt\.en-GB: missing$/,
  );
  const extra = changed('apartments/zirbe.json', (a) => (a.pictures[0].alt['it'] = 'Foto'));
  assert.throws(
    () => readContent(extra),
    /pictures\.0\.alt\.it: a language site\.json does not list$/,
  );
  assert.throws(
    () => readContent(changed('apartments/zirbe.json', (a) => (a.pictures[0].alt['en-GB'] = ' '))),
    /apartments\/zirbe\.json\n {2}pictures\.0\.alt\.en-GB: empty or only spaces/,
  );
  assert.throws(
    () => readContent(changed('texts.en-GB.json', (texts) => (texts.weeks.title = ''))),
    /texts\.en-GB\.json\n {2}weeks\.title: empty or only spaces/,
  );
  assert.throws(
    () => readContent(changed('apartments/zirbe.json', (a) => (a.pictures = []))),
    /apartments\/zirbe\.json\n {2}pictures: at least one picture/,
  );
  assert.throws(
    () =>
      readContent(
        changed('apartments/zirbe.json', (a) => (a.pictures[0].file = 'http://example.com/a.png')),
      ),
    /pictures\.0\.file: not a file in pictures\/ or an https address/,
  );
});

test('the generated site gives each picture its files and its texts by address prefix', async () => {
  const out = mkdtempSync(join(root, 'generated-'));
  await writeContent('content/demo', out, cache);
  const site = readFileSync(join(out, 'site.ts'), 'utf8');
  const value = JSON.parse(site.slice(site.indexOf('= ') + 2, site.lastIndexOf(';\nexport')));
  const [first] = value.apartments[0].pictures;
  assert.deepEqual(Object.keys(first.alt), ['de', 'en']);
  // Generated: the page labels it.
  assert.equal(first.generated, true);
  assert.deepEqual([first.width, first.height], [1536, 1024]);
  assert.deepEqual(
    first.sources.map((s) => s.width),
    [480, 960, 1440, 1536],
  );
  assert.match(first.sources[0].url, /^\/pictures\/apartments\/zirbe-1-480\.[0-9a-f]{8}\.webp$/);
  assert.ok(existsSync(join(out, first.sources[0].url)));
  // A season's hero, with its texts by prefix and its credit, in its files and its portrait crop's.
  const { hero } = value.seasons.winter;
  assert.deepEqual(Object.keys(hero.alt), ['de', 'en']);
  assert.deepEqual(Object.keys(hero), [
    'alt',
    'credit',
    'width',
    'height',
    'sources',
    'portrait',
    'previews',
  ]);
  assert.match(hero.sources[0].url, /^\/pictures\/hero\/hero-winter-480\.[0-9a-f]{8}\.webp$/);
  assert.match(hero.portrait.sources[0].url, /^\/pictures\/hero\/hero-winter-portrait-480\./);
  assert.ok(existsSync(join(out, hero.portrait.sources[0].url)));
  // Link previews and their 1:1 and 4:3 crops: the hero's, and each apartment's first picture in
  // each season, as JPEGs.
  assert.match(hero.previews[0], /^\/pictures\/previews\/hero-winter-1200x630\.[0-9a-f]{8}\.jpg$/);
  assert.match(value.apartments[0].previews.summer[0], /^\/pictures\/previews\/zirbe-1-/);
  assert.match(value.apartments[0].previews.winter[0], /^\/pictures\/previews\/zirbe-2-/);
  const sizes = await Promise.all(hero.previews.map((url) => sharp(join(out, url)).metadata()));
  assert.deepEqual(
    sizes.map(({ format, width, height }) => [format, width, height]),
    [
      ['jpeg', 1200, 630],
      ['jpeg', 1200, 1200],
      ['jpeg', 1200, 900],
    ],
  );
  // The sources are served only as their converted files.
  assert.ok(!existsSync(join(out, 'pictures', 'zirbe-1.webp')));
  assert.ok(!existsSync(join(out, 'pictures', 'hero-winter.webp')));
  assert.equal(await writeContent('content/demo', out, cache), 0);
  // A season's icon that is also its hero is still served as it is, for the tab.
  const shared = changed(
    'site.json',
    (site) => (site.seasons.winter.hero.file = site.seasons.winter.icon),
  );
  await writeContent(shared, out, cache);
  assert.ok(existsSync(join(out, 'pictures', 'icon-winter.svg')));
});

// The demo's Zirbe with a plan of three zones, each shown by its pictures, and its drawing.
const drawing =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400"><path d="M0 0H600V400H0Z" fill="#454a48"/></svg>';
function planned(change = () => {}, svg = drawing) {
  const dir = changed('apartments/zirbe.json', (apartment) => {
    const shown = ['room', 'room', 'kitchenette', 'kitchenette', 'bathroom'];
    apartment.pictures.forEach((picture, index) => (picture.zones = [shown[index]]));
    const names = (en, de) => ({ 'de-AT': de, 'en-GB': en });
    apartment.plan = {
      file: 'pictures/zirbe-plan.svg',
      alt: names('Floor plan of the studio', 'Grundriss der Stube'),
      zones: [
        {
          key: 'room',
          name: names('Room', 'Stube'),
          points: [
            [0, 0],
            [400, 0],
            [400, 400],
            [0, 400],
          ],
          label: [200, 200],
        },
        {
          key: 'kitchenette',
          name: names('Kitchenette', 'Küchenzeile'),
          points: [
            [400, 0],
            [600, 0],
            [600, 200],
            [400, 200],
          ],
          label: [500, 100],
        },
        {
          key: 'bathroom',
          name: names('Bathroom', 'Bad'),
          points: [
            [400, 200],
            [600, 200],
            [600, 400],
            [400, 400],
          ],
          label: [500, 300],
        },
      ],
    };
    change(apartment);
  });
  writeFileSync(join(dir, 'pictures', 'zirbe-plan.svg'), svg);
  return dir;
}

test('a plan is optional, and each of its zones is shown by a picture of the plan', () => {
  readContent(planned());
  assert.throws(
    () => readContent(planned((a) => delete a.plan)),
    /zirbe\.json\n {2}pictures\.0\.zones: no plan$/,
  );
  assert.throws(
    () => readContent(planned((a) => (a.pictures[1].zones = ['room', 'sauna']))),
    /zirbe\.json\n {2}pictures\.1\.zones: sauna is not a zone of the plan$/,
  );
  assert.throws(
    () => readContent(planned((a) => delete a.pictures[4].zones)),
    /zirbe\.json\n {2}plan\.zones\.2: no picture in winter names bathroom$/,
  );
  // A room shown in one season only: its picture's twin names another.
  assert.throws(
    () => readContent(planned((a) => (a.pictures[1].zones = ['kitchenette']))),
    /zirbe\.json\n {2}plan\.zones\.0: no picture in winter names room$/,
  );
  // A picture may show two zones, or none.
  readContent(
    planned((a) => {
      a.pictures[4].zones = ['bathroom', 'room'];
      delete a.pictures[0].zones;
    }),
  );
});

test("a plan's keys are checked: its zones, their keys, points and label", () => {
  for (const [change, message] of [
    [(a) => (a.plan.zones = []), /plan\.zones: at least one zone/],
    [(a) => (a.plan.zones[1].key = 'room'), /plan\.zones: a zone key is listed twice/],
    [(a) => (a.plan.zones[0].key = 'Room'), /plan\.zones\.0\.key/],
    [(a) => a.plan.zones[0].points.splice(2), /plan\.zones\.0\.points: at least three points/],
    [(a) => (a.plan.zones[0].points[1] = [400, 0, 1]), /plan\.zones\.0\.points\.1/],
    [(a) => (a.plan.zones[0].points[1] = ['400', '0']), /plan\.zones\.0\.points\.1\.0/],
    [(a) => (a.plan.zones[0].label = [1]), /plan\.zones\.0\.label/],
    [(a) => (a.pictures[0].zones = []), /pictures\.0\.zones/],
    [(a) => (a.pictures[0].zones = ['room', 'room']), /pictures\.0\.zones: a zone is listed twice/],
    [(a) => (a.plan.file = 'pictures/zirbe-plan.png'), /plan\.file: not an SVG file in pictures/],
  ])
    assert.throws(() => readContent(planned(change)), message);
});

test("a plan's alternative text and its zones' names are given in exactly the site's languages", () => {
  assert.throws(
    () => readContent(planned((a) => delete a.plan.alt['de-AT'])),
    /zirbe\.json\n {2}plan\.alt\.de-AT: missing$/,
  );
  assert.throws(
    () => readContent(planned((a) => delete a.plan.zones[0].name['en-GB'])),
    /zirbe\.json\n {2}plan\.zones\.0\.name\.en-GB: missing$/,
  );
  assert.throws(
    () => readContent(planned((a) => (a.plan.zones[1].name.it = 'Cucina'))),
    /zirbe\.json\n {2}plan\.zones\.1\.name\.it: a language site\.json does not list$/,
  );
  assert.throws(
    () => readContent(planned((a) => (a.plan.zones[1].name['en-GB'] = ''))),
    /plan\.zones\.1\.name\.en-GB: empty or only spaces/,
  );
});

test("a plan's drawing is an SVG file with a viewBox, no text, no script and no other file", () => {
  const svg = (inside, viewBox = '0 0 600 400') =>
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${viewBox}">${inside}</svg>`;
  const refused = (file, message) =>
    assert.throws(
      () => readContent(planned(undefined, file)),
      new RegExp(`plan\\.file: pictures/zirbe-plan\\.svg ${message}`),
    );
  refused('', 'is not an SVG document in UTF-8');
  refused('<svg>', 'is not an SVG document in UTF-8');
  refused(svg('').replace(' viewBox="0 0 600 400"', ''), 'has no viewBox of four numbers');
  refused(svg('', '0 0 600'), 'has no viewBox of four numbers');
  refused(svg('', '0 0 600,,400'), 'has no viewBox of four numbers');
  refused(svg('', '0 0 600 400,'), 'has no viewBox of four numbers');
  refused(svg('', '0 0 0x10 400'), 'has no viewBox of four numbers');
  refused(svg('', '0 0 1e309 400'), 'has no viewBox of four numbers');
  refused(svg('', '0 0 0 400'), 'has no viewBox of four numbers');
  refused(svg('<text x="1" y="1">KITCHEN</text>'), "has text: the page writes the zones' names");
  refused(svg('<script>alert(1)</script>'), 'has a script');
  refused(svg('<rect width="1" height="1" onclick="alert(1)"/>'), 'has a script in onclick');
  refused(svg('<image href="photo.jpg"/>'), 'refers to another file in href');
  refused(svg('<use xlink:href="other.svg#a"/>'), 'refers to another file in xlink:href');
  refused(
    svg('<rect width="1" height="1" style="fill: url(other.svg#p)"/>'),
    'refers to another file in style',
  );
  refused(svg('<style>@import "other.css";</style>'), 'refers to another file');
  refused(svg('<style>rect { fill: URL(other.svg#p) }</style>'), 'refers to another file');
  refused(
    `<?xml-stylesheet href="other.css"?>${svg('')}`,
    'has an xml-stylesheet line: style it with a <style> inside it',
  );
  const gone = planned();
  rmSync(join(gone, 'pictures', 'zirbe-plan.svg'));
  assert.throws(() => readContent(gone), /plan\.file: pictures\/zirbe-plan\.svg does not exist$/);
  // References within the drawing, its patterns and their uses, are its own; commas may part the
  // viewBox's numbers.
  readContent(
    planned(
      undefined,
      svg(
        `<defs><pattern id="wood" width="4" height="4"/></defs><rect id="r" width="9" height="9" fill="url(#wood)"/><rect width="9" height="9" fill="url('#wood')" style='fill: URL( "#wood")'/><use href="#r"/><use xlink:href="#r"/>`,
        '-28, -28 656 4.56e2',
      ),
    ),
  );
});

test("a plan's zones and their labels lie within the drawing's viewBox", () => {
  assert.throws(
    () => readContent(planned((a) => (a.plan.zones[2].points[2] = [600, 400.5]))),
    /zirbe\.json\n {2}plan\.zones\.2\.points\.2: outside the drawing's viewBox$/,
  );
  assert.throws(
    () => readContent(planned((a) => (a.plan.zones[0].label = [-1, 200]))),
    /zirbe\.json\n {2}plan\.zones\.0\.label: outside the drawing's viewBox$/,
  );
});

test('the generated site gives a plan its own address, its viewBox and its texts by prefix', async () => {
  const dir = planned();
  const out = mkdtempSync(join(root, 'generated-'));
  await writeContent(dir, out, cache);
  const site = readFileSync(join(out, 'site.ts'), 'utf8');
  const value = JSON.parse(site.slice(site.indexOf('= ') + 2, site.lastIndexOf(';\nexport')));
  const { plan, pictures } = value.apartments[0];
  assert.match(plan.url, /^\/pictures\/apartments\/zirbe-plan\.[0-9a-f]{8}\.svg$/);
  assert.equal(readFileSync(join(out, plan.url), 'utf8'), drawing);
  assert.ok(!existsSync(join(out, 'pictures', 'zirbe-plan.svg')));
  assert.deepEqual(plan.viewBox, [0, 0, 600, 400]);
  assert.deepEqual(plan.alt, { de: 'Grundriss der Stube', en: 'Floor plan of the studio' });
  assert.deepEqual(plan.zones[1], {
    key: 'kitchenette',
    name: { de: 'Küchenzeile', en: 'Kitchenette' },
    points: [
      [400, 0],
      [600, 0],
      [600, 200],
      [400, 200],
    ],
    label: [500, 100],
  });
  assert.deepEqual(pictures[2].zones, ['kitchenette']);
  // An apartment without a plan has none, and its pictures no zones.
  const ahorn = value.apartments.find((apartment) => apartment.slug === 'ahorn');
  assert.ok(!('plan' in ahorn));
  assert.ok(ahorn.pictures.every((picture) => !('zones' in picture)));
});

test('an anchor the pages already use is refused', () => {
  for (const taken of ['top', 'booking', 'month-winter-0'])
    assert.throws(
      () => readContent(changed('texts.en-GB.json', (texts) => (texts.map.anchor = taken))),
      /map\.anchor/,
    );
});

test("the home page's sections have an anchor each", () => {
  const same = changed('texts.en-GB.json', (texts) => (texts.apartments.anchor = 'free-weeks'));
  assert.throws(
    () => readContent(same),
    /texts\.en-GB\.json\n {2}apartments\.anchor: free-weeks is weeks\.anchor too/,
  );
  const map = changed('texts.de-AT.json', (texts) => (texts.map.anchor = 'wohnungen'));
  assert.throws(() => readContent(map), /map\.anchor: wohnungen is apartments\.anchor too/);
});

test('two languages with one address prefix are refused', () => {
  const dir = changed('site.json', (site) => (site.languages[1] = 'en-US'));
  assert.throws(() => readContent(dir), /one address prefix/);
});

test('a language that is not a canonical tag is refused', () => {
  const dir = changed('site.json', (site) => (site.languages[1] = 'en_gb'));
  assert.throws(() => readContent(dir), /languages\.1: not a language tag/);
});

test('a language is named in its own language, from its tag', () => {
  const names = (dir) =>
    readContent(dir).site.languages.map(({ tag, code, name }) => [tag, code, name]);
  assert.deepEqual(names('content/demo'), [
    ['en-GB', 'en', 'English'],
    ['de-AT', 'de', 'Deutsch'],
  ]);
  assert.deepEqual(names('e2e/content')[0], ['it', 'it', 'Italiano']);
});

test('a third season is refused', () => {
  const dir = changed('site.json', (site) => (site.seasons.autumn = site.seasons.winter));
  assert.throws(
    () => readContent(dir),
    /site\.json\n {2}seasons: only winter and summer, one or both/,
  );
});

test('a season cannot start on 29 February', () => {
  const dir = changed('site.json', (site) => (site.seasons.summer.start = '02-29'));
  assert.throws(() => readContent(dir), /seasons\.summer\.start: not a day of every year/);
});

test('two seasons need a start each, a single season none', () => {
  const both = changed('site.json', (site) => delete site.seasons.summer.start);
  assert.throws(() => readContent(both), /seasons\.summer\.start: two seasons need a start/);
  const one = changed('site.json', (site) => delete site.seasons.summer);
  assert.throws(() => readContent(one), /seasons\.winter\.start: a single season covers/);
});

test('main weeks lie inside their season, also across the new year', () => {
  const main = (name, from, to) =>
    changed('site.json', (site) => (site.seasons[name].main = { from, to }));
  for (const [name, from, to] of [
    ['summer', '06-01', '08-15'],
    ['winter', '12-01', '03-31'],
    ['winter', '09-01', '09-01'],
    ['winter', '12-01', '02-29'],
  ])
    assert.doesNotThrow(() => readContent(main(name, from, to)));
  for (const [name, from, to] of [
    ['summer', '08-15', '06-01'],
    ['summer', '03-01', '06-01'],
    ['summer', '06-01', '09-01'],
    ['winter', '03-01', '12-01'],
  ])
    assert.throws(
      () => readContent(main(name, from, to)),
      new RegExp(`seasons\\.${name}\\.main: main weeks run from a day to a later one`),
    );
  const one = changed('site.json', (site) => {
    delete site.seasons.summer;
    delete site.seasons.winter.start;
    site.seasons.winter.main = { from: '12-01', to: '03-31' };
  });
  assert.throws(() => readContent(one), /seasons\.winter\.main: a single season has no main/);
});

test('the texts name exactly the seasons the site lists', () => {
  const extra = changed('site.json', (site) => {
    delete site.seasons.summer;
    delete site.seasons.winter.start;
    delete site.seasons.winter.main;
  });
  assert.throws(() => readContent(extra), /texts\.en-GB\.json\n {2}seasons\.summer: a season/);
});

test('each hero has its alternative text in every language the site lists', () => {
  const missing = changed('site.json', (site) => delete site.seasons.summer.hero.alt['en-GB']);
  assert.throws(
    () => readContent(missing),
    /site\.json\n {2}seasons\.summer\.hero\.alt\.en-GB: missing/,
  );
  const extra = changed('site.json', (site) => (site.seasons.winter.hero.alt.fr = 'Une vue'));
  assert.throws(() => readContent(extra), /seasons\.winter\.hero\.alt\.fr: a language site\.json/);
});

test('a hero photo must exist', () => {
  const dir = changed('site.json', (site) => (site.seasons.winter.hero.file = 'pictures/gone.jpg'));
  assert.throws(() => readContent(dir), /seasons\.winter\.hero\.file: pictures\/gone\.jpg/);
});

test('every season needs its icon, an SVG file that exists', () => {
  const icon = (value) => changed('site.json', (site) => (site.seasons.summer.icon = value));
  assert.throws(() => readContent(icon(undefined)), /seasons\.summer\.icon/);
  assert.throws(() => readContent(icon('pictures/hero-summer.webp')), /not an SVG file/);
  assert.throws(() => readContent(icon('pictures/gone.svg')), /pictures\/gone\.svg does not exist/);
  const dir = changed();
  cpSync(join(dir, 'pictures/hero-summer.webp'), join(dir, 'pictures/icon-summer.svg'));
  assert.throws(() => readContent(dir), /icon-summer\.svg is not an SVG document in UTF-8/);
  const svg = readFileSync(join(dir, 'pictures/icon-winter.svg'), 'utf8');
  for (const broken of [svg.slice(0, svg.indexOf('>') + 1), svg.replace('</g>', '')]) {
    writeFileSync(join(dir, 'pictures/icon-summer.svg'), broken);
    assert.throws(() => readContent(dir), /icon-summer\.svg is not an SVG document in UTF-8/);
  }
  // A stray byte in the licence comment, the rest intact.
  const at = svg.indexOf('Lucide');
  writeFileSync(
    join(dir, 'pictures/icon-summer.svg'),
    Buffer.concat([Buffer.from(svg.slice(0, at)), Buffer.from([0xff]), Buffer.from(svg.slice(at))]),
  );
  assert.throws(() => readContent(dir), /icon-summer\.svg is not an SVG document in UTF-8/);
  writeFileSync(join(dir, 'pictures/icon-summer.svg'), svg.replaceAll('"', "'"));
  readContent(dir);
  writeFileSync(
    join(dir, 'pictures/icon-summer.svg'),
    `<?xml version="1.0"?>\n<!-- A note -->\n${svg}`,
  );
  readContent(dir);
});

test('a feature names any Lucide icon, and only those', () => {
  const dir = changed('site.json', (site) => (site.features[0].icon = 'mountain-snow'));
  assert.equal(readContent(dir).site.features[0].icon, 'mountain-snow');
  const wrong = changed('site.json', (site) => (site.features[0].icon = 'chalet'));
  assert.throws(
    () => readContent(wrong),
    /site\.json\n {2}features\.0\.icon: chalet is not a Lucide icon/,
  );
});

test('two names of one icon import it once', async () => {
  const dir = changed('site.json', (site) => {
    site.features[0].icon = 'heading-1';
    site.features[1].icon = 'heading1';
  });
  const out = mkdtempSync(join(root, 'generated-'));
  await writeContent(dir, out, cache);
  const icons = readFileSync(join(out, 'icons.ts'), 'utf8');
  assert.equal(icons.match(/lucideHeading1/g).length, 2);
});

test('the site lists up to five features, or none, each with its text in every language', () => {
  const none = changed('site.json', (site) => (site.features = []));
  assert.deepEqual(readContent(none).site.features, []);
  const six = changed('site.json', (site) =>
    site.features.push(...site.features.map((feature) => ({ ...feature }))),
  );
  assert.throws(() => readContent(six), /site\.json\n {2}features: /);
  const missing = changed('site.json', (site) => delete site.features[1].text['en-GB']);
  assert.throws(() => readContent(missing), /site\.json\n {2}features\.1\.text\.en-GB: missing/);
  const extra = changed('site.json', (site) => (site.features[0].text.fr = 'Pour 2'));
  assert.throws(() => readContent(extra), /features\.0\.text\.fr: a language site\.json/);
});

test('an amenity names a Lucide icon, and its icon is imported', async () => {
  const wrong = changed('site.json', (site) => (site.amenities[2].icon = 'chalet'));
  assert.throws(
    () => readContent(wrong),
    /site\.json\n {2}amenities\.2\.icon: chalet is not a Lucide icon/,
  );
  const out = mkdtempSync(join(root, 'generated-'));
  await writeContent('content/demo', out, cache);
  assert.match(readFileSync(join(out, 'icons.ts'), 'utf8'), /lucideCookingPot/);
});

test('a code is listed once, in an area or alone', () => {
  const dir = changed('site.json', (site) => site.amenities[2].codes.push('PETS_NOT_ALLOWED'));
  assert.throws(() => readContent(dir), /site\.json\n {2}amenities: a code is listed twice/);
});

test('an area is named in every language, and every language labels each code', () => {
  const missing = changed('site.json', (site) => delete site.amenities[3].name['de-AT']);
  assert.throws(() => readContent(missing), /site\.json\n {2}amenities\.3\.name\.de-AT: missing/);
  const unlabelled = bothTexts((texts) => delete texts.amenities.codes.WIFI);
  assert.throws(
    () => readContent(unlabelled),
    /texts\.en-GB\.json\n {2}amenities\.codes\.WIFI: missing/,
  );
  const named = changed('site.json', (site) => (site.amenities[2].area = 'general'));
  assert.throws(() => readContent(named), /site\.json\n {2}amenities\.2/);
});

test('a room names a Lucide icon once, and every language names exactly the listed rooms', () => {
  const icon = changed('site.json', (site) => (site.rooms[0].icon = 'chalet'));
  assert.throws(
    () => readContent(icon),
    /site\.json\n {2}rooms\.0\.icon: chalet is not a Lucide icon/,
  );
  const twice = changed('site.json', (site) => site.rooms.push({ ...site.rooms[0] }));
  assert.throws(() => readContent(twice), /site\.json\n {2}rooms: a room code is listed twice/);
  const missing = changed('texts.de-AT.json', (texts) => delete texts.amenities.rooms.BATHROOM);
  assert.throws(
    () => readContent(missing),
    /texts\.de-AT\.json\n {2}amenities\.rooms\.BATHROOM: missing/,
  );
  const extra = bothTexts((texts) => (texts.amenities.rooms.KITCHEN = 'Küche'));
  assert.throws(
    () => readContent(extra),
    /texts\.en-GB\.json\n {2}amenities\.rooms\.KITCHEN: a room site\.json does not list/,
  );
});

test('the contact gives its address, the other parts as the site likes', () => {
  const address = (site) => site.contact.address;
  const only = changed('site.json', (site) => (site.contact = { address: address(site) }));
  assert.deepEqual(Object.keys(readContent(only).site.contact), ['address']);
  for (const change of [(site) => delete site.contact, (site) => delete site.contact.address])
    assert.throws(() => readContent(changed('site.json', change)), /contact/);
});

test('a contact address is given in its parts', () => {
  const dir = changed('site.json', (site) => (site.contact.address = ['Musterweg 0']));
  assert.throws(() => readContent(dir), /contact\.address/);
  const part = changed('site.json', (site) => delete site.contact.address.postalCode);
  assert.throws(() => readContent(part), /contact\.address\.postalCode/);
});

test("a contact address's country is a known two-letter code", () => {
  const country = (value) => changed('site.json', (site) => (site.contact.address.country = value));
  for (const value of ['Österreich', 'at', 'XX'])
    assert.throws(
      () => readContent(country(value)),
      /contact\.address\.country[^]*not a known two-letter country code/,
    );
});

test("the site's address is https and its host alone", () => {
  for (const url of [
    'http://example.com',
    'https://example.com/',
    'https://example.com/de',
    'https://a&b.example',
  ])
    assert.throws(() => readContent(changed('site.json', (site) => (site.url = url))), /url/);
  assert.throws(() => readContent(changed('site.json', (site) => delete site.url)), /url/);
});

test('every page a link of the header, the footer or a fold leads to has a description', () => {
  const without = (file) =>
    changed(file, (markdown) => markdown.replace(/^description:.*\n(  .*\n)*/m, ''));
  for (const file of ['pages/faq.de-AT.md', 'pages/zirbe/arrival.en-GB.md'])
    assert.throws(
      () => readContent(without(file)),
      new RegExp(`${file.replace('.', '\\.')}\n {2}description: missing`),
    );
  // An unlisted page needs none, and the home page and the credits always have one.
  assert.equal(readContent('content/demo').pages.en['zirbe/guide'].description, undefined);
  for (const key of ['home', 'credits'])
    assert.throws(
      () => readContent(changed('texts.de-AT.json', (texts) => delete texts[key].description)),
      new RegExp(`texts\\.de-AT\\.json\n {2}${key}\\.description`),
    );
  // The credits without a link in the footer need none.
  const undescribed = (texts) => delete texts.credits.description;
  const unlinked = changed(
    'site.json',
    (site) => site.footer.pop(),
    'texts.de-AT.json',
    undescribed,
    'texts.en-GB.json',
    undescribed,
  );
  assert.equal(readContent(unlinked).texts.en.credits.description, undefined);
  const long = changed('texts.en-GB.json', (texts) => (texts.home.description = 'x'.repeat(161)));
  assert.throws(() => readContent(long), /home\.description: at most 160 characters/);
});

test('the footer shows the parts of the contact it names, each one the contact gives', () => {
  const footer = (list) => changed('site.json', (site) => (site.contact.footer = list));
  assert.deepEqual(readContent(footer(['name', 'email'])).site.contact.footer, ['name', 'email']);
  assert.throws(
    () =>
      readContent(
        changed('site.json', (site) => {
          delete site.contact.phone;
          site.contact.footer = ['phone'];
        }),
      ),
    /contact: footer names a part the contact does not give/,
  );
  assert.throws(() => readContent(footer(['fax'])), /contact\.footer\.0/);
  assert.throws(() => readContent(footer(['name', 'name'])), /a part is listed twice/);
  // An empty list hides the contact in the footer.
  assert.deepEqual(readContent(footer([])).site.contact.footer, []);
});

test('a change the schema does not know is refused', () => {
  const dir = changed(
    'site.json',
    (site) => (site.seasons.winter.hero.credit.changes = ['tinted']),
  );
  assert.throws(() => readContent(dir), /seasons\.winter\.hero\.credit\.changes\.0/);
});

test('a change without its text in one language is named', () => {
  const dir = changed('texts.de-AT.json', (texts) => delete texts.credits.changes.scaled);
  assert.throws(
    () => readContent(dir),
    /texts\.de-AT\.json\n {2}credits\.changes\.scaled: missing/,
  );
});

const withoutMap = (texts) => delete texts.map;
const noPoint = (apartment) => {
  delete apartment.lat;
  delete apartment.lon;
};

test('the map is optional, and without it no apartment has a point', () => {
  const edits = ['site.json', (site) => delete site.map, 'texts.de-AT.json', withoutMap];
  const withPoints = changed(...edits, 'texts.en-GB.json', withoutMap);
  assert.throws(() => readContent(withPoints), /zirbe\.json\n {2}lat, lon: no map in site\.json/);
  const apartments = ['zirbe', 'laerche', 'ahorn'].flatMap((slug) => [
    `apartments/${slug}.json`,
    noPoint,
  ]);
  const without = changed(...edits, 'texts.en-GB.json', withoutMap, ...apartments);
  assert.throws(
    () => readContent(without),
    /map\n {2}\(folder\): no map in site\.json; delete the folder/,
  );
  rmSync(join(without, 'map'), { recursive: true });
  assert.throws(
    () => readContent(without),
    /parking\.map\.json\n {2}\(file\): no map in site\.json/,
  );
  rmSync(join(without, 'pages', 'parking.map.json'));
  rmSync(join(without, 'pages', 'zirbe', 'arrival.map.json'));
  assert.equal(readContent(without).site.map, undefined);
  const named = changed(...edits, ...apartments);
  for (const path of ['map', 'pages/parking.map.json', 'pages/zirbe/arrival.map.json'])
    rmSync(join(named, path), { recursive: true });
  assert.throws(() => readContent(named), /texts\.en-GB\.json\n {2}map: no map in site\.json/);
});

test('with a map every apartment has its point inside the box', () => {
  const missing = changed('apartments/laerche.json', (apartment) => delete apartment.lon);
  assert.throws(() => readContent(missing), /laerche\.json\n {2}lat, lon: both needed with a map/);
  const outside = changed('apartments/laerche.json', (apartment) => (apartment.lat = 47.5));
  assert.throws(() => readContent(outside), /laerche\.json\n {2}lat, lon: outside the map's box/);
});

test('a route to a place goes through points inside the box, from an apartment the map walks from', () => {
  const outside = changed('site.json', (site) => (site.map.places[2].via.zirbe[0].lat = 47.5));
  assert.throws(
    () => readContent(outside),
    /site\.json\n {2}map\.places\.2\.via\.zirbe\.0: outside the map's box/,
  );
  const elsewhere = changed(
    'site.json',
    (site) => (site.map.places[2].via.birke = [{ lat: 47.39, lon: 12.64 }]),
  );
  assert.throws(
    () => readContent(elsewhere),
    /site\.json\n {2}map\.places\.2\.via\.birke: not an apartment the map walks from/,
  );
  // An apartment's page walks from that apartment alone.
  const other = changed(
    'pages/zirbe/arrival.map.json',
    (map) => (map.places[0].via = { laerche: [{ lat: 47.39, lon: 12.64 }] }),
  );
  assert.throws(
    () => readContent(other),
    /arrival\.map\.json\n {2}places\.0\.via\.laerche: not an apartment the map walks from/,
  );
  // The routes script checks them too, before it asks the router or writes a route.
  const routes = readFileSync(join(elsewhere, 'map', 'routes.json'), 'utf8');
  const run = spawnSync(process.execPath, ['scripts/map-routes.mjs'], {
    env: { ...process.env, CONTENT_DIR: elsewhere },
    encoding: 'utf8',
  });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /via\.birke: not an apartment the map walks from/);
  assert.equal(readFileSync(join(elsewhere, 'map', 'routes.json'), 'utf8'), routes);
});

test('an apartment called constructor has no waypoints unless the place gives them', () => {
  assert.deepEqual(waypoints({}, 'constructor'), []);
  assert.deepEqual(waypoints({ via: { zirbe: [] } }, 'constructor'), []);
  const points = [{ lat: 47.39, lon: 12.64 }];
  assert.equal(waypoints({ via: { constructor: points } }, 'constructor'), points);
});

test('the box is at most 0.1° each way, and each place inside it', () => {
  const wide = changed('site.json', (site) => (site.map.box.east = 12.71));
  assert.throws(() => readContent(wide), /site\.json\n {2}map\.box: at most 0\.1° each way/);
  const turned = changed('site.json', (site) => (site.map.box.west = 12.68));
  assert.throws(() => readContent(turned), /map\.box: west and south below east and north/);
  const outside = changed('site.json', (site) => (site.map.places[1].lon = 12.7));
  assert.throws(() => readContent(outside), /site\.json\n {2}map\.places\.1: outside the box/);
  // Spans of exactly 0.1° in decimals pass; the tiles' grid ends at 85° and before 180° east.
  const box = (b) => siteSchema.shape.map.unwrap().shape.box.safeParse(b);
  assert.ok(box({ west: 12.6, south: 47.3, east: 12.7, north: 47.4 }).success);
  assert.ok(!box({ west: 12.6, south: 47.3, east: 12.7, north: 47.40001 }).success);
  assert.ok(!box({ west: 12.6, south: 85.95, east: 12.7, north: 86 }).success);
  assert.ok(!box({ west: 179.95, south: 47.3, east: 180, north: 47.4 }).success);
});

test("a place names a Lucide icon, and its drawing goes with the map's code alone", async () => {
  const wrong = changed('site.json', (site) => (site.map.places[0].icon = 'gondola'));
  assert.throws(
    () => readContent(wrong),
    /site\.json\n {2}map\.places\.0\.icon: gondola is not a Lucide icon/,
  );
  const out = mkdtempSync(join(root, 'generated-'));
  await writeContent('content/demo', out, cache);
  const drawings = readFileSync(join(out, 'map-icons.ts'), 'utf8');
  for (const name of ['lucideCableCar', 'lucideBus', 'lucideSquareParking'])
    assert.match(drawings, new RegExp(`"${name}":"<svg`));
  assert.doesNotMatch(readFileSync(join(out, 'icons.ts'), 'utf8'), /CableCar|Bus|SquareParking/);
});

test("an apartment's coordinates are precise when the file writes both to five decimals", () => {
  assert.equal(writtenPrecisely('{ "lat": 47.38850, "lon": -12.62862 }'), true);
  assert.equal(writtenPrecisely('{ "lat": 47.39, "lon": 12.62862 }'), false);
  assert.equal(writtenPrecisely('{ "lat": 47.38857, "lon": 12.6286 }'), false);
  assert.equal(writtenPrecisely('{ "name": "Zirbe" }'), false);
  // The content build keeps the answer for each apartment.
  const { apartments } = readContent('content/demo').site;
  assert.equal(apartments.find(({ slug }) => slug === 'ahorn').precise, true);
});

test('a place is named in every language, with texts for listed seasons only', () => {
  const cases = [
    [(site) => delete site.map.places[1].name['en-GB'], /map\.places\.1\.name\.en-GB: missing/],
    [
      (site) => (site.map.places[3].name.fr = 'Supermarché'),
      /map\.places\.3\.name\.fr: a language site\.json does not list/,
    ],
    [
      (site) => delete site.map.places[0].winter['de-AT'],
      /site\.json\n {2}map\.places\.0\.winter\.de-AT: missing/,
    ],
  ];
  for (const [change, error] of cases)
    assert.throws(() => readContent(changed('site.json', change)), error);
  // The texts files named the places before 0.6.0.
  const old = bothTexts((texts) => (texts.map.places = { schattberg: { name: 'Schattberg' } }));
  assert.throws(() => readContent(old), /texts\.en-GB\.json\n {2}map: Unrecognized key: "places"/);
  const withoutWinter = (texts) => delete texts.seasons.winter;
  const single = changed(
    'site.json',
    (site) => {
      delete site.seasons.winter;
      delete site.seasons.summer.start;
      delete site.seasons.summer.main;
    },
    'texts.de-AT.json',
    withoutWinter,
    'texts.en-GB.json',
    withoutWinter,
    ...['zirbe', 'laerche', 'ahorn'].flatMap((slug) => [
      `apartments/${slug}.json`,
      (apartment) =>
        (apartment.pictures = apartment.pictures.filter(({ season }) => season !== 'winter')),
    ]),
  );
  assert.throws(
    () => readContent(single),
    /site\.json\n {2}map\.places\.0\.winter: a season site\.json does not list/,
  );
});

test('the tiles were cut for the box, and are there', () => {
  const moved = changed('site.json', (site) => (site.map.box.west = 12.601));
  assert.throws(
    () => readContent(moved),
    /map\/tiles\.json\n {2}box: cut for another box than site\.json's; run scripts\/map-tiles\.mjs/,
  );
  const gone = changed('site.json', () => undefined);
  const { build, count } = JSON.parse(readFileSync(join(gone, 'map', 'tiles.json'), 'utf8'));
  const column = join(gone, 'map', 'tiles', build, '15');
  const x = readdirSync(column)[0];
  rmSync(join(column, x, readdirSync(join(column, x))[0]));
  assert.throws(
    () => readContent(gone),
    new RegExp(
      `map/tiles/\\d+\\n  \\(folder\\): ${count - 1} of ${count} tiles; run scripts/map-tiles`,
    ),
  );
  rmSync(join(gone, 'map', 'tiles'), { recursive: true });
  assert.throws(() => readContent(gone), new RegExp(`\\(folder\\): 0 of ${count} tiles; run`));
  rmSync(join(gone, 'map', 'tiles.json'));
  assert.throws(() => readContent(gone), /map\/tiles\.json\n {2}\(file\): missing; run/);
});

test('one route for each apartment and place, from the points they have now', () => {
  const missing = changed('map/routes.json', (routes) => routes.features.pop());
  assert.throws(
    () => readContent(missing),
    /map\/routes\.json\n {2}zirbe\/arrival: zirbe to bus-stop: missing; run scripts\/map-routes\.mjs/,
  );
  const moved = changed('apartments/zirbe.json', (apartment) => (apartment.lat += 0.0001));
  assert.throws(
    () => readContent(moved),
    /map\/routes\.json\n {2}zirbe to schattberg: computed before a point moved; run/,
  );
  const placeMoved = changed('site.json', (site) => (site.map.places[2].lon += 0.0001));
  assert.throws(() => readContent(placeMoved), /zirbe to tourist-office: computed before a point/);
  const office = (change) => changed('site.json', (site) => change(site.map.places[2]));
  const viaMoved = office((place) => (place.via.zirbe[0].lon += 1e-4));
  assert.throws(() => readContent(viaMoved), /zirbe to tourist-office: computed before a point/);
  const viaGone = office((place) => delete place.via);
  assert.throws(() => readContent(viaGone), /zirbe to tourist-office: computed before a point/);
  const viaAdded = office((place) => (place.via.ahorn = [{ lat: 47.389, lon: 12.635 }]));
  assert.throws(() => readContent(viaAdded), /ahorn to tourist-office: computed before a point/);
  const pageVia = changed(
    'pages/zirbe/arrival.map.json',
    (map) => (map.places[0].via = { zirbe: [{ lat: 47.39, lon: 12.64 }] }),
  );
  assert.throws(() => readContent(pageVia), /zirbe\/arrival: zirbe to bus-stop: computed before/);
  const fewer = changed('site.json', (site) => site.map.places.pop());
  assert.throws(
    () => readContent(fewer),
    /map\/routes\.json\n {2}zirbe to supermarket: not a pair of the content; run/,
  );
});

test('a map needs the theme to name its own colours', () => {
  const dir = changed('site.json', () => undefined);
  const file = join(dir, 'theme.css');
  writeFileSync(file, readFileSync(file, 'utf8').replace(/--color-poi-shop:[^;]+;/, ''));
  assert.throws(() => readContent(dir), /theme\.css\n {2}--color-poi-shop: a map needs it/);
});

test('a map colour counts when declared, not in a comment, with any space before its colon', () => {
  const dir = changed('site.json', () => undefined);
  const file = join(dir, 'theme.css');
  const theme = readFileSync(file, 'utf8');
  writeFileSync(file, theme.replace(/(--color-poi-shop):/, '$1 :'));
  assert.doesNotThrow(() => readContent(dir));
  writeFileSync(file, theme.replace(/(--color-poi-shop:[^;]+;)/, '/* $1 */'));
  assert.throws(() => readContent(dir), /--color-poi-shop: a map needs it/);
  // Only in one season's rule, it would leave the other season without it.
  const [declaration] = theme.match(/--color-poi-shop:[^;]+;/);
  writeFileSync(
    file,
    theme.replace(declaration, '').replace(/(\[data-season='summer'\] \{)/, `$1 ${declaration}`),
  );
  assert.throws(() => readContent(dir), /--color-poi-shop: a map needs it/);
});

test('the theme names its weights on :root', () => {
  for (const name of ['medium', 'strong']) {
    const dir = changed('site.json', () => undefined);
    const file = join(dir, 'theme.css');
    const theme = readFileSync(file, 'utf8');
    writeFileSync(file, theme.replace(new RegExp(`--font-weight-${name}:[^;]+;`), ''));
    assert.throws(
      () => readContent(dir),
      new RegExp(`theme\\.css\\n {2}--font-weight-${name}: missing`),
    );
  }
});

test("the site's name is measured in the theme's font at the medium weight, guessed without a font", () => {
  assert.equal(readContent('content/demo').site.nameWidth, 4.808);
  const dir = changed('site.json', () => undefined);
  const file = join(dir, 'theme.css');
  writeFileSync(file, readFileSync(file, 'utf8').replace(/(--font-weight-medium:)[^;]+/, '$1 700'));
  assert.equal(readContent(dir).site.nameWidth, 5.105);
  assert.equal(readContent('e2e/content').site.nameWidth, 0.55 * 10);
});

test("a theme's pair below its contrast is refused and named, in the season it fails", () => {
  const dir = changed('site.json', () => undefined);
  const file = join(dir, 'theme.css');
  const theme = readFileSync(file, 'utf8');
  const edit = (from, to) => writeFileSync(file, theme.replace(from, to));
  edit(/(\[data-season='summer'\] \{)/, '$1 --color-ink-soft: #7a868e;');
  assert.throws(
    () => readContent(dir),
    /theme\.css\n {2}--color-ink-soft on --color-ground in summer: 3\.31:1, needs 4\.5:1/,
  );
  edit(/--color-edge:[^;]+;/, '--color-edge: #aaa;');
  assert.throws(
    () => readContent(dir),
    /--color-edge on --color-ground in winter: 2\.06:1, needs 3:1/,
  );
  // The calendar's days on the chosen week's tint, and the notice's focus ring on oak.
  edit(/--color-accent-soft:[^;]+;/, '--color-accent-soft: #a8b4c4;');
  assert.throws(() => readContent(dir), /--color-ink-soft on --color-accent-soft in winter/);
  edit(/--color-oak:[^;]+;/, '--color-oak: #9a9a9a;');
  assert.throws(
    () => readContent(dir),
    /--color-accent on --color-oak in winter: [\d.]+:1, needs 3:1/,
  );
  // Text that passes on both colours of a mix may fail on the mix.
  edit(
    /--color-ground:[^;]+;([\s\S]*)--color-surface:[^;]+;([\s\S]*)--color-ink:[^;]+;/,
    '--color-ground: #ff0000;$1--color-surface: #008a8a;$2--color-ink: #000000;',
  );
  assert.throws(
    () => readContent(dir),
    /--color-ink on --color-ground mixed half with --color-surface in winter: 2\.8\d:1/,
  );
  // A single season's site names no season.
  const other = mkdtempSync(join(root, 'content-'));
  cpSync('e2e/content', other, { recursive: true });
  const otherTheme = join(other, 'theme.css');
  writeFileSync(
    otherTheme,
    readFileSync(otherTheme, 'utf8').replace(/--color-accent:[^;]+;/, '--color-accent: #c08070;'),
  );
  assert.throws(
    () => readContent(other),
    /--color-accent on --color-ground: [\d.]+:1, needs 4\.5:1/,
  );
});

test("a theme's checked colours are #rgb or #rrggbb, and none is missing", () => {
  const dir = changed('site.json', () => undefined);
  const file = join(dir, 'theme.css');
  const theme = readFileSync(file, 'utf8');
  const edit = (from, to) => writeFileSync(file, theme.replace(from, to));
  edit(/--color-ink:[^;]+;/, '--color-ink: #000;');
  assert.doesNotThrow(() => readContent(dir));
  edit(/--color-ink:[^;]+;/, '--color-ink: oklch(0.3 0.02 240);');
  assert.throws(
    () => readContent(dir),
    /theme\.css\n {2}--color-ink: oklch\(0\.3 0\.02 240\) is not a #rgb or #rrggbb colour/,
  );
  edit(/--color-oak:[^;]+;/, '');
  assert.throws(() => readContent(dir), /theme\.css\n {2}--color-oak: missing/);
});

test("the map's colours are measured on what they cross, from the theme's", () => {
  const dir = changed('site.json', () => undefined);
  const file = join(dir, 'theme.css');
  const theme = readFileSync(file, 'utf8');
  const edit = (from, to) => writeFileSync(file, theme.replace(from, to));
  edit(/--color-trail:[^;]+;/, '--color-trail: #c8bfa8;');
  assert.throws(
    () => readContent(dir),
    /theme\.css\n {2}the map's trail on its land in winter: [\d.]+:1, needs 3:1/,
  );
  // The water's names are worked out from the water and the ink.
  edit(/--color-water:[^;]+;/, '--color-water: #4a6a80;');
  assert.throws(
    () => readContent(dir),
    /the map's waterName on its water in winter: [\d.]+:1, needs 4\.5:1/,
  );
  // A faded route lies on its white casing, which may be darker than the ground.
  const grey = {
    ground: '#ffffff',
    surface: '#dddddd',
    edge: '#666666',
    'ink-soft': '#444444',
    line: '#eeeeee',
    oak: '#eeeeee',
    accent: '#606060',
    'accent-soft': '#f4f4f4',
  };
  writeFileSync(
    file,
    Object.entries(grey).reduce(
      (css, [name, color]) =>
        css.replace(new RegExp(`--color-${name}:[^;]+;`, 'g'), `--color-${name}: ${color};`),
      theme,
    ),
  );
  assert.throws(
    () => readContent(dir),
    /the map's faded on its routeCasing in winter: 2\.94:1, needs 3:1/,
  );
  // Every map colour is in the one form the build reads, the pitch's too.
  edit(/--color-pitch:[^;]+;/, '--color-pitch: palegreen;');
  assert.throws(() => readContent(dir), /--color-pitch: palegreen is not a #rgb or #rrggbb colour/);
  // The test site has no map and no map colours, and passes: a site without a map is not measured.
});

test("the build reads a theme's colours as the browser does", () => {
  const dir = changed('site.json', () => undefined);
  const file = join(dir, 'theme.css');
  const theme = readFileSync(file, 'utf8');
  const write = (css) => writeFileSync(file, css);
  // Space in a season's selector, and a rule without its last semicolon.
  write(`${theme}\n[data-season = "summer"] { --color-ink: #fff }`);
  assert.throws(() => readContent(dir), /--color-ink on --color-ground in summer/);
  write(`${theme}\n:root { --color-ink: #111 }\n:root { --color-ink-soft: #222 }`);
  assert.doesNotThrow(() => readContent(dir));
  // A later rule wins over an earlier one of the same weight.
  write(
    `${theme.replace(/(\[data-season='summer'\] \{\s*)--color-accent:[^;]+;/, '$1--color-accent: #fff;')}\n:root { --color-accent: #3b587c; }`,
  );
  assert.doesNotThrow(() => readContent(dir));
  // !important would win over a later rule, so it is refused.
  write(`:root { --color-ink: #fff !important; }\n${theme}`);
  assert.throws(() => readContent(dir), /--color-ink: !important is not allowed/);
  // A property anywhere else is refused, since the build could not tell where it applies.
  write(`${theme}\nhtml[data-season='summer'] { --color-ink: #fff; }`);
  assert.throws(
    () => readContent(dir),
    /--color-ink: declared in html\[data-season='summer'\]; only :root and \[data-season='…'\] may declare it/,
  );
  write(`${theme}\n@media (prefers-color-scheme: dark) { :root { --color-ink: #fff; } }`);
  assert.throws(() => readContent(dir), /--color-ink: declared in @media; only :root/);
});

test('the lifts are taken for the box the map has now', () => {
  const lifts = changed('map/lifts.json', (file) => (file.box.east += 0.001));
  assert.throws(
    () => readContent(lifts),
    /map\/lifts\.json\n {2}box: taken for another box than site\.json's; run scripts\/map-lifts\.mjs/,
  );
  const gone = changed('site.json', () => undefined);
  rmSync(join(gone, 'map', 'lifts.json'));
  assert.throws(() => readContent(gone), /map\/lifts\.json\n {2}\(file\): missing; run/);
});

test('the tiles are served by their build, and the site module names their address', async () => {
  const out = mkdtempSync(join(root, 'generated-'));
  await writeContent('content/demo', out, cache);
  const { build } = JSON.parse(readFileSync('content/demo/map/tiles.json', 'utf8'));
  assert.ok(existsSync(join(out, 'map', 'tiles', build, '15')));
  assert.match(
    readFileSync(join(out, 'site.ts'), 'utf8'),
    new RegExp(`"tiles": "/map/tiles/${build}"`),
  );
});

test('a map writes its labels in the font theme.css names, which must be a file', () => {
  assert.equal(readContent('content/demo').site.map.font, '/fonts/jost-latin-wght-normal.woff2');
  const dir = changed('site.json', () => undefined);
  rmSync(join(dir, 'fonts'), { recursive: true });
  assert.throws(
    () => readContent(dir),
    /theme\.css\n {2}@font-face: a map needs a \.woff2 file in fonts\//,
  );
});

test("a page's map has a title and lists places inside the box, each with a Lucide icon and a name in every language", () => {
  const sidecar = 'pages/parking.map.json';
  const cases = [
    [(map) => delete map.title, /parking\.map\.json\n {2}title: /],
    [(map) => delete map.title['en-GB'], /parking\.map\.json\n {2}title\.en-GB: missing/],
    [(map) => (map.title.fr = 'Parking'), /title\.fr: a language site\.json does not list/],
    [
      (map) => (map.places[0].lat = 47.5),
      /parking\.map\.json\n {2}places\.0: outside the map's box/,
    ],
    [
      (map) => (map.places[1].icon = 'parking-meterx'),
      /places\.1\.icon: parking-meterx is not a Lucide icon/,
    ],
    [(map) => delete map.places[0].name['de-AT'], /places\.0\.name\.de-AT: missing/],
    [
      (map) => (map.places[0].name.fr = 'Parking'),
      /places\.0\.name\.fr: a language site\.json does not list/,
    ],
    [(map) => (map.places[1].key = map.places[0].key), /places: a place key is listed twice/],
    [(map) => (map.places = []), /places: at least one place/],
    [
      (map) => map.places.forEach((place) => (place.more = true)),
      /places: every place behind more: the list would be empty/,
    ],
  ];
  for (const [change, error] of cases)
    assert.throws(() => readContent(changed(sidecar, change)), error);
  const unlisted = changed('site.json', () => undefined);
  writeFileSync(join(unlisted, 'pages', 'zirbe', 'heating.map.json'), '{ "places": [] }');
  assert.throws(() => readContent(unlisted), /zirbe\/heating\.map\.json\n {2}\(file\): not a page/);
});

test("a page's map walks from each apartment, or from its own apartment alone", () => {
  const { pages } = readContent('content/demo');
  const { title, places } = pages.en['zirbe/arrival'].map;
  assert.equal(title, 'From the bus stop');
  assert.deepEqual(
    places.map(({ key }) => key),
    ['bus-stop'],
  );
  assert.equal(pages.de.parking.map.title, 'Der Weg vom Auto');
  assert.equal(pages.en.faq.map, undefined);
  const moved = changed('pages/zirbe/arrival.map.json', (map) => (map.places[0].lon += 1e-4));
  assert.throws(
    () => readContent(moved),
    /routes\.json\n {2}zirbe\/arrival: zirbe to bus-stop: computed before a point moved/,
  );
  const shared = changed('apartments/ahorn.json', (apartment) => (apartment.lat += 1e-4));
  assert.throws(() => readContent(shared), /ahorn to schattberg: computed before/);
  const { features } = JSON.parse(readFileSync('content/demo/map/routes.json', 'utf8'));
  const pairs = features
    .filter(({ properties: p }) => p.page)
    .map(({ properties: p }) => `${p.page} ${p.apartment} ${p.place}`);
  assert.deepEqual(pairs, [
    'parking zirbe zentrum',
    'parking zirbe schattberg',
    'parking laerche zentrum',
    'parking laerche schattberg',
    'parking ahorn zentrum',
    'parking ahorn schattberg',
    'zirbe/arrival zirbe bus-stop',
  ]);
});

test('the routes go into a module of their own, for the map alone', async () => {
  const out = mkdtempSync(join(root, 'generated-'));
  await writeContent('content/demo', out, cache);
  const routes = readFileSync(join(out, 'routes.ts'), 'utf8');
  // The committed routes' metres, which the weekly map data run may change.
  const { features } = JSON.parse(readFileSync('content/demo/map/routes.json', 'utf8'));
  for (const { properties: p } of features.filter(({ properties: p }) => p.apartment === 'zirbe'))
    assert.match(
      routes,
      new RegExp(`"apartment": "zirbe",\\s+"place": "${p.place}",\\s+"meters": ${p.meters}`),
    );
  for (const file of ['site.ts', 'places.ts', 'page.en.parking.ts'])
    assert.doesNotMatch(readFileSync(join(out, file), 'utf8'), /"line"|"via"/);
  assert.match(
    readFileSync(join(out, 'places.ts'), 'utf8'),
    /"Tourismusverband"[^]*"Tourist office"/,
  );
  // A page's map names its places in its page's language alone.
  const arrival = readFileSync(join(out, 'page.en.zirbe.arrival.ts'), 'utf8');
  assert.match(arrival, /"en": "Ronachgrund bus stop"/);
  assert.doesNotMatch(arrival, /Haltestelle/);
});

test('the lifts go into a module of their own, for the map alone', async () => {
  const out = mkdtempSync(join(root, 'generated-'));
  await writeContent('content/demo', out, cache);
  assert.match(
    readFileSync(join(out, 'lifts.ts'), 'utf8'),
    /"kind": "gondola",\s+"name": "Kohlmaisbahn I",\s+"line": \[/,
  );
});

test('a content page needs its file in every language, and a page site.json does not list none', () => {
  const noFile = changed('site.json', () => undefined);
  rmSync(join(noFile, 'pages', 'faq.en-GB.md'));
  assert.throws(() => readContent(noFile), /pages\/faq\.en-GB\.md\n {2}\(file\): missing/);
  const unlisted = changed('site.json', (site) => {
    site.pages = site.pages.filter((key) => key !== 'imprint');
    site.footer = site.footer.filter((key) => key !== 'imprint');
  });
  assert.throws(() => readContent(unlisted), /imprint\.de-AT\.md\n {2}\(file\): not a page/);
});

test("a page's file opens with its path and description, in the YAML that prettier writes", () => {
  const head = (lines) =>
    changed('pages/faq.en-GB.md', (markdown) => markdown.replace(/^---\n[^]*?\n---\n/, lines));
  const read = (lines) => readContent(head(lines)).pages.en.faq;
  assert.equal(
    read("---\npath: faq\ndescription:\n  'Answers: it''s all\n  here.'\n---\n").description,
    "Answers: it's all here.",
  );
  assert.equal(
    read('---\npath: faq\ndescription: "Answers: here"\n---\n').description,
    'Answers: here',
  );
  const refused = [
    ['', /starts with its path and description between --- lines/],
    ['---\ndescription: Answers\n---\n', /path: Invalid input/],
    ['---\npath: faq\ndescription: Answers: all\n---\n', /description: put it in quotes/],
    ['---\npath: faq\ndescription: "Answers\n---\n', /description: not a text in double quotes/],
    ['---\npath: faq\nAnswers\n---\n', /has "Answers" between its --- lines/],
    ['---\npath: faq\ntitle: FAQ\n---\n', /Unrecognized key: "title"/],
    ['---\npath: faq\npath: questions\n---\n', /path: given twice/],
    ['---\npath: faq\ndescription: >\n  Answers\n---\n', /description: put it in quotes/],
    ['---\npath: faq\ndescription: - Answers\n---\n', /description: put it in quotes/],
    ['---\npath: Faq\n---\n', /path: Invalid string/],
  ];
  for (const [lines, message] of refused)
    assert.throws(() => read(lines), new RegExp(`faq\\.en-GB\\.md\n {2}${message.source}`), lines);
});

test("a link says its page's title, or its own text in a language that gives one", () => {
  const { site } = readContent('content/demo');
  assert.deepEqual(site.header, ['about', 'faq']);
  const [de, en] = ['de', 'en'].map((code) => site.languages.find((one) => one.code === code));
  assert.deepEqual([de.links.about, de.links.faq, de.links.terms], ['Über uns', 'FAQ', 'AGB']);
  assert.deepEqual(
    [en.links.faq, en.links.terms, en.links.credits],
    ['FAQ', 'Rental terms', 'Picture credits'],
  );
});

test('a page file that no page lists is refused', () => {
  const dir = changed('site.json', () => undefined);
  writeFileSync(join(dir, 'pages', 'guide.en-GB.md'), '# Guide\n');
  assert.throws(() => readContent(dir), /guide\.en-GB\.md\n {2}\(file\): not a page/);
});

test("an apartment's page needs its file in every language, and its key is the apartments'", () => {
  const noFile = changed('site.json', () => undefined);
  rmSync(join(noFile, 'pages', 'zirbe', 'guide.en-GB.md'));
  assert.throws(() => readContent(noFile), /pages\/zirbe\/guide\.en-GB\.md\n {2}\(file\): missing/);
  const shared = changed('apartments/zirbe.json', (zirbe) => zirbe.pages.push('faq'));
  assert.throws(
    () => readContent(shared),
    /zirbe\.json\n {2}pages\.2: faq is a page of the site too/,
  );
  const fixed = changed('apartments/zirbe.json', (zirbe) => zirbe.pages.push('book'));
  assert.throws(() => readContent(fixed), /zirbe\.json\n {2}pages\.2: taken by a page/);
});

test('a page a fold links to is public, and any other unlisted', () => {
  assert.deepEqual(readContent('content/demo').site.apartments[0].public, ['arrival']);
  const none = changed('apartments/zirbe.json', (zirbe) => delete zirbe.goodToKnow);
  assert.deepEqual(readContent(none).site.apartments[0].public, []);
});

test('a fold is named in every language, with a Lucide icon, and holds only what it shows', () => {
  const fold = (change) => changed('apartments/zirbe.json', (zirbe) => change(zirbe.goodToKnow[0]));
  const text = (markdown) => fold((note) => (note.text['en-GB'] = markdown));
  const refused = [
    [fold((note) => delete note.title['en-GB']), /goodToKnow\.0\.title\.en-GB: missing/],
    [fold((note) => (note.text.fr = 'Texte')), /goodToKnow\.0\.text\.fr: a language/],
    [fold((note) => (note.icon = 'no-such-icon')), /goodToKnow\.0\.icon: no-such-icon is not/],
    [text('## Getting here'), /text\.en-GB: has <h2>, which a fold does not show/],
    [text('![The house](pictures/house.webp)'), /has <img>, which a fold does not show/],
    [text('[Here](javascript:alert)'), /links to javascript:alert/],
    [
      text('[Heating](/en/apartments/zirbe/heating)'),
      /links to \/en\/apartments\/zirbe\/heating, which is no apartment's page/,
    ],
    [text('[Getting here](/en/apartments/laerche/getting-here)'), /which is no apartment's page/],
  ];
  for (const [dir, message] of refused) assert.throws(() => readContent(dir), message);
  // The apartment's own page, its booking step and an outside address are no page to check.
  const allowed = text(
    '[Zirbe](/en/apartments/zirbe), [book](/en/apartments/zirbe/book), [web](https://example.com)',
  );
  assert.deepEqual(readContent(allowed).site.apartments[0].public, ['arrival']);
});

test("a file in an apartment's pages folder that it does not list is refused, as is a folder", () => {
  const file = changed('site.json', () => undefined);
  writeFileSync(join(file, 'pages', 'zirbe', 'heating.en-GB.md'), '# Heating\n');
  assert.throws(
    () => readContent(file),
    /zirbe\/heating\.en-GB\.md\n {2}\(file\): not a page and language apartments\/zirbe\.json lists/,
  );
  const folder = changed('site.json', () => undefined);
  mkdirSync(join(folder, 'pages', 'laerche'));
  assert.throws(
    () => readContent(folder),
    /pages\/laerche\n {2}\(file\): not a page and language site\.json lists/,
  );
});

const pathed = (file, path) =>
  changed(file, (markdown) => markdown.replace(/^path: .*$/m, `path: ${path}`));

test("an apartment's page has an address of its own below the apartment's", () => {
  const guide = 'pages/zirbe/guide.en-GB.md';
  assert.throws(
    () => readContent(pathed(guide, 'book')),
    /guide\.en-GB\.md\n {2}path: book is the address of \S*texts\.en-GB\.json book\.path too/,
  );
  assert.throws(
    () => readContent(pathed(guide, 'getting-here')),
    /guide\.en-GB\.md\n {2}path: getting-here is the address of \S*arrival\.en-GB\.md path too/,
  );
  // A site page's address lies one level higher.
  const site = readContent(pathed(guide, 'faq'));
  assert.equal(english(site).paths['zirbe/guide'], 'faq');
});

test('the header and the footer link only to pages, and a page key is not one of the fixed pages', () => {
  const footer = changed('site.json', (site) => site.footer.push('guide'));
  assert.throws(() => readContent(footer), /site\.json\n {2}footer\.5: guide is not a page/);
  const header = changed('site.json', (site) => (site.header = ['about', 'credits']));
  assert.throws(() => readContent(header), /site\.json\n {2}header\.1: credits is not a page/);
  const both = changed('site.json', (site) => site.footer.push('faq'));
  assert.throws(() => readContent(both), /site\.json\n {2}footer\.5: faq is in the header too/);
  const french = changed('site.json', (site) => (site.header[1].link.fr = 'FAQ'));
  assert.throws(
    () => readContent(french),
    /header\.1: faq has a link text in a language site\.json does not list/,
  );
  for (const key of ['credits', 'home', 'apartment']) {
    const fixed = changed('site.json', (site) => site.pages.push(key));
    assert.throws(() => readContent(fixed), /site\.json\n {2}pages\.6: taken by a page/, key);
  }
});

test('an apartment may have any slug, also one an object has, such as constructor', () => {
  const dir = changed('site.json', () => undefined);
  const rename = (path) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const file = join(path, entry.name);
      if (entry.isDirectory()) rename(file);
      else if (/\.(json|md)$/.test(file))
        writeFileSync(
          file,
          readFileSync(file, 'utf8').replace(/(["/])zirbe(?=["/])/g, '$1constructor'),
        );
    }
  };
  rename(dir);
  cpSync(join(dir, 'apartments', 'zirbe.json'), join(dir, 'apartments', 'constructor.json'));
  rmSync(join(dir, 'apartments', 'zirbe.json'));
  cpSync(join(dir, 'pages', 'zirbe'), join(dir, 'pages', 'constructor'), { recursive: true });
  rmSync(join(dir, 'pages', 'zirbe'), { recursive: true });
  assert.equal(english(readContent(dir)).paths['constructor/guide'], 'guide');
});

test('two pages may not share an address', () => {
  assert.throws(
    () => readContent(pathed('pages/terms.en-GB.md', 'privacy')),
    /terms\.en-GB\.md\n {2}path: privacy is the address of \S*privacy\.en-GB\.md path too/,
  );
  assert.throws(
    () => readContent(pathed('pages/about.en-GB.md', 'picture-credits')),
    /about\.en-GB\.md\n {2}path: picture-credits is the address of \S*texts\.en-GB\.json credits\.path/,
  );
  const texts = changed('texts.en-GB.json', (texts) => (texts.credits.path = 'apartments'));
  assert.throws(
    () => readContent(texts),
    /texts\.en-GB\.json\n {2}credits\.path: apartments is the address of \S*texts\.en-GB\.json apartment\.path too/,
  );
});

// A page's Markdown after the lines a page's file opens with.
const headed = (markdown, path = 'faq') => `---\npath: ${path}\n---\n\n${markdown}`;

test('a content page opens with its title and holds only what a page shows', () => {
  const refused = [
    ['Text first.\n\n# Title', /starts with its title/],
    ['## Title', /starts with its title/],
    ['# Title\n\n# Again', /a second # heading/],
    ['<h1>Title</h1>', /starts with its title/],
    ['# Title\n\n<a>Contact</a>', /a link without an address/],
    ['# Title\n\nA <span>word</span>.', /has <span>/],
    ['# Title\n\n![](pictures/bed.webp)', /shows pictures\/bed\.webp without an alternative text/],
    ['# Title\n\n![A bed](https://x.example/bed.webp)', /give a file in pictures\//],
    ['# Title\n\n![A bed](pictures/.bed.webp)', /give a file in pictures\//],
    ['# Title\n\n![A bed](pictures/bed.webp "Bed")', /has title on <img>/],
    ['# Title\n\nSee ![A bed](pictures/bed.webp).', /outside a paragraph of its own/],
    ['# Title\n\nSee [![A bed](pictures/bed.webp)](/en).', /outside a paragraph of its own/],
    ['# Title\n\n[A ![bed](pictures/bed.webp)](/en)', /outside a paragraph of its own/],
    ['# Title\n\n[![A bed](pictures/bed.webp)](javascript:alert(1))', /links to javascript:/],
    ...['47', '721', '160px', '0160', ''].map((width) => [
      `# Title\n\n<img src="pictures/bed.webp" alt="A bed" width="${width}">`,
      new RegExp(`shows pictures/bed\\.webp ${width} wide: give a width from 48 to 720`),
    ]),
    ['# Title\n\n<img src="pictures/bed.webp" alt="A bed" height="80">', /has height on <img>/],
    ...[
      '<img src="pictures/bed.webp" alt="A bed" class="round">',
      '<img src="pictures/bed.webp" alt="A bed" width="80" class="oval">',
    ].map((img) => [
      `# Title\n\n${img}`,
      /shows pictures\/bed\.webp with class (round|oval): only a picture with a width takes class round/,
    ]),
    ['# Title\n\n```\ncode\n```', /has <pre>/],
    ['# Title\n\n<p class="x">Text</p>', /has class on <p>/],
    ['# Title\n\n[Here](javascript:alert(1))', /links to javascript:alert\(1\)/],
    ['# Title\n\n[Here](//other.example)', /links to \/\/other\.example/],
    ['# Title\n\n[Here](#part)', /links to #part, which no heading or question on the page has/],
    [
      '# Title\n\n## Content',
      /a ## heading whose text gives no id, or one the pages use: Content \(content\)/,
    ],
    ['# Title\n\n## ?', /a ## heading whose text gives no id, or one the pages use: \? \(\)/],
    [
      '# Title\n\n## Arrival\n\n<details id="arrival">\n<summary>Q</summary>\n\nA.\n\n</details>',
      /the id arrival twice/,
    ],
    ['# Title\n\n<details id="a">\n\nNo summary.\n\n</details>', /does not open with a <summary>/],
    ['# Title\n\n<details>\n<summary>Q</summary>\n\nA.\n\n</details>', /without an id/],
    [
      '# Title\n\n<details id="content">\n<summary>Q</summary>\n\nA.\n\n</details>',
      /one the pages use: content/,
    ],
    [
      '# Title\n\n<details id="a">\n<summary>Q</summary>\n\nA.\n\n</details>\n\n<details id="a">\n<summary>R</summary>\n\nB.\n\n</details>',
      /the id a twice/,
    ],
    [
      '# Title\n\n<details id="a">\n<summary>Q</summary>\nAnswer\n</details>',
      /text outside a paragraph: Answer; leave a blank line/,
    ],
    ['# Title\n\n<p>Text <summary>Q</summary></p>', /a <summary> that does not open a <details>/],
    ['# Title\n\n<summary>Q</summary>', /a <summary> that does not open a <details>/],
    [
      '# Title\n\n<details id="a">\n<summary>Q <a href="/x">here</a></summary>\n\nA.\n\n</details>',
      /a link in a question's <summary>/,
    ],
    [
      '# Title\n\n<details id="a">\n<summary></summary>\n\nA.\n\n</details>',
      /a question without text/,
    ],
    [
      '# Title\n\n<details id="a">\n<summary>:info: </summary>\n\nA.\n\n</details>',
      /a question without text/,
    ],
    ['# ![A bed](pictures/bed.webp)', /outside a paragraph of its own/],
    ['# <span></span>', /has <span>/],
    ['# <strong> </strong>', /a title without text/],
    ['<style>p { color: red }</style>\n\n# Title', /starts with its title/],
    ['# Title\n\n<style>p { color: red }</style>', /has <style>/],
  ];
  for (const [markdown, reason] of refused)
    assert.throws(
      () => readPage('page.md', headed(markdown), '/en'),
      new RegExp(`page\\.md\\n {2}.*${reason.source}`),
      markdown,
    );
});

test("a content page's title is its heading, and its tables scroll in a frame", () => {
  const page = readPage(
    'page.md',
    headed(
      '# Our *terms*\n\nSee [the FAQ](/en/faq) or [mail us](mailto:a@b.example).\n\n| A | B |\n|---|--:|\n| 1 | 2 |\n\n<details id="arrival">\n<summary>When?</summary>\n\nFrom 4 pm.\n\n</details>\n',
    ),
    '/en',
  );
  assert.equal(page.title, 'Our terms');
  assert.match(page.html, /^<p>See <a href="\/en\/faq">the FAQ<\/a>/);
  assert.match(
    page.html,
    /<div class="table-frame"><table>[\s\S]*<th align="right">B<\/th>[\s\S]*<\/table><\/div>/,
  );
  assert.match(
    page.html,
    /<details id="arrival">\n<summary><span>When\?<\/span><\/summary><p>From 4 pm\.<\/p>\n<\/details>$/,
  );
});

test("a page's comments stay in its file, also one above the title", () => {
  const page = readPage(
    'page.md',
    headed(
      '<!-- TODO: the title -->\n\n# Terms\n\n<!--\nA note\nover lines\n-->\n\nText <!-- inline --> here.\n\n<details id="keys">\n<summary>Keys?<!-- ask --></summary>\n\n<!-- in an answer -->\n\nBy the door.\n\n</details>\n',
      'terms',
    ),
    '/en',
  );
  assert.equal(page.title, 'Terms');
  assert.doesNotMatch(page.html, /<!--|-->|TODO|note|inline|ask|answer/);
  assert.match(page.html, /<p>Text  here\.<\/p>/);
});

test("a page's ## headings take an id from their text, and a link to an id leads to it at the page's path", () => {
  const page = readPage(
    'page.md',
    headed(
      '# FAQ\n\n- [Über die Anreise](#uber-die-anreise)\n- [Keys](#keys)\n\n## Über die Anreise\n\n### Straße\n\n<details id="keys">\n<summary>Keys?</summary>\n\nBy the door.\n\n</details>\n',
      'fragen',
    ),
    '/de',
  );
  assert.match(page.html, /<a href="\/de\/fragen#uber-die-anreise">Über die Anreise<\/a>/);
  assert.match(page.html, /<a href="\/de\/fragen#keys">Keys<\/a>/);
  assert.match(page.html, /<h2 id="uber-die-anreise">Über die Anreise<\/h2>/);
  assert.match(page.html, /<h3>Straße<\/h3>/);
});

test("a page's heading, question and quote may open with an icon, which leaves the id as it was", () => {
  const page = readPage(
    'page.md',
    headed(
      '# FAQ\n\n> :info: Made up.\n>\n> Twice.\n\n## :key-round: Über die *Anreise*\n\n### :flame: Heat\n\n#### :flame: Stays\n\nText :flame: here.\n\n> Quote :flame: here.\n\n<details id="keys">\n<summary>:door-open: Keys?</summary>\n\nBy the door.\n\n</details>\n',
      'fragen',
    ),
    '/de',
  );
  const icon = '<svg [^>]*class="icon" aria-hidden="true">(?:<(?!/svg)[^>]+>)+</svg>';
  assert.match(page.html, new RegExp(`^<blockquote class="note">\\n${icon}<p>Made up\\.</p>`));
  assert.match(
    page.html,
    new RegExp(`<h2 id="uber-die-anreise">${icon}<span>Über die <em>Anreise</em></span></h2>`),
  );
  assert.match(page.html, new RegExp(`<h3>${icon}<span>Heat</span></h3>`));
  assert.match(page.html, new RegExp(`<summary>${icon}<span>Keys\\?</span></summary>`));
  assert.match(page.html, /<h4>:flame: Stays<\/h4>\n<p>Text :flame: here\.<\/p>\n<blockquote>/);
  assert.throws(
    () => readPage('page.md', headed('# FAQ\n\n## :heat: Heat', 'fragen'), '/de'),
    /page\.md\n {2}has the icon :heat:, which Lucide lacks/,
  );
});

test("a page's picture may have a width and a link", () => {
  const page = readPage(
    'page.md',
    headed(
      '# Partners\n\n<img src="pictures/logo.webp" alt="Glemmtal mountain school" width="160">\n\n[![The village](pictures/village.webp)](https://village.example)\n\n<details id="logo">\n<summary>Logo?</summary>\n\n<a href="/en"><img src="pictures/logo.webp" alt="Home" width="48"></a>\n\n</details>\n',
      'partners',
    ),
    '/en',
  );
  assert.match(page.html, /^<p><img src="pictures\/logo\.webp" alt="[^"]+" width="160"><\/p>/);
  assert.match(page.html, /<p><a href="https:\/\/village\.example"><img [^>]+><\/a><\/p>/);
  assert.deepEqual(page.pictures, [
    { file: 'pictures/logo.webp', width: 160 },
    { file: 'pictures/village.webp' },
    { file: 'pictures/logo.webp', width: 48 },
  ]);
});

test("a page's picture exists, and a credit is for a picture a page shows", () => {
  const missing = changed('site.json', () => undefined);
  writeFileSync(
    join(missing, 'pages/faq.en-GB.md'),
    headed('# FAQ\n\n![A bed](pictures/bed.webp)\n'),
  );
  assert.throws(
    () => readContent(missing),
    /faq\.en-GB\.md\n {2}shows pictures\/bed\.webp, which does not exist/,
  );
  const unshown = changed('site.json', (site) =>
    site.pictures.push({ ...site.pictures[0], file: 'pictures/ahorn-1.webp' }),
  );
  assert.throws(
    () => readContent(unshown),
    /site\.json\n {2}pictures\.1: pictures\/ahorn-1\.webp is on no page/,
  );
  const uncredited = changed('site.json', (site) => delete site.pictures[0].credit);
  assert.throws(() => readContent(uncredited), /site\.json\n {2}pictures\.0\.credit/);
  const unnamed = changed(
    'site.json',
    (site) => (site.pictures[0].credit.changes = ['cropped']),
    'texts.de-AT.json',
    (texts) => delete texts.credits.changes.cropped,
    'texts.en-GB.json',
    (texts) => delete texts.credits.changes.cropped,
  );
  assert.throws(
    () => readContent(unnamed),
    /texts\.en-GB\.json\n {2}credits\.changes\.cropped: missing/,
  );
});

test("a page's picture is converted, and the page names its files wherever it shows it", async () => {
  // The page's body, after the lines it opens with.
  const dir = changed('pages/faq.en-GB.md', (markdown) =>
    markdown.replace(
      /\n# [^]*/,
      '\n# FAQ\n\n![The village](pictures/saalbach-summer.webp)\n\n![Again](pictures/saalbach-summer.webp)\n',
    ),
  );
  const out = mkdtempSync(join(root, 'generated-'));
  await writeContent(dir, out, cache);
  const files = readdirSync(join(out, 'pictures', 'pages'));
  const page = readFileSync(join(out, 'page.en.faq.ts'), 'utf8');
  assert.equal(files.filter((file) => file.startsWith('saalbach-summer-')).length, 4);
  assert.equal(page.match(/ srcset=/g).length, 2);
  // Served only as its conversions.
  assert.ok(!existsSync(join(out, 'pictures', 'saalbach-summer.webp')));
  assert.match(
    page,
    /<img src=\\"\/pictures\/pages\/saalbach-summer-480\.[0-9a-f]{8}\.webp\\" alt=\\"The village\\" srcset=\\"[^"]* 1920w\\" sizes=\\"\(min-width: 49rem\) 45rem, \(min-width: 48rem\) calc\(100vw - 4rem\), calc\(100vw - 2rem\)\\" width=\\"1920\\" height=\\"1440\\" loading=\\"lazy\\">/,
  );
  for (const [, url] of page.matchAll(/(\/pictures\/pages\/[^ ]+\.webp)/g))
    assert.ok(existsSync(join(out, url)), url);
});

test("a page's picture at a set width is converted at it and twice it, and shown at it", async () => {
  // The page's body, after the lines it opens with.
  const dir = changed('pages/faq.en-GB.md', (markdown) =>
    markdown.replace(
      /\n# [^]*/,
      '\n# FAQ\n\n![The village](pictures/saalbach-summer.webp)\n\n<img src="pictures/saalbach-summer.webp" alt="Small" width="300">\n\n<img src="pictures/saalbach-summer.webp" alt="Round" width="200" class="round">\n',
    ),
  );
  const out = mkdtempSync(join(root, 'generated-'));
  await writeContent(dir, out, cache);
  const page = readFileSync(join(out, 'page.en.faq.ts'), 'utf8');
  assert.match(
    page,
    /<img src=\\"\/pictures\/pages\/saalbach-summer-300\.[0-9a-f]{8}\.webp\\" alt=\\"Small\\" width=\\"300\\" srcset=\\"[^"]* 300w, [^"]*saalbach-summer-600\.[0-9a-f]{8}\.webp 600w\\" sizes=\\"\(min-width: 332px\) 300px, calc\(100vw - 2rem\)\\" class=\\"sized\\" height=\\"225\\" loading=\\"lazy\\">/,
  );
  assert.match(page, /alt=\\"The village\\" srcset=\\"[^"]* 1920w\\"/);
  assert.match(page, /alt=\\"Round\\" [^>]*class=\\"round sized\\"/);
});
