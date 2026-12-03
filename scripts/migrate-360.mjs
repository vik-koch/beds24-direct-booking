// Moves a content folder's page texts to where #360 put them: a content page's path and
// description into its own file, the application's pages' into their texts, a link text that
// differs from its page's title into site.json, the heroes' alternative texts beside the heroes,
// each home page section's heading and anchor into its own block, the location's the map's, and
// the hero's features' texts and the amenity areas' names beside them in site.json.
// Run once on a deployment's content: node scripts/migrate-360.mjs <dir>
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readPage } from './content.mjs';

const dir = resolve(process.argv[2] ?? '');
const raw = (file) => readFileSync(join(dir, file), 'utf8');
const json = (file) => JSON.parse(raw(file));
// On one line where the file had it so, or where it is new and fits in 100 columns, as prettier
// keeps it; spread over lines otherwise.
const flat = (value) =>
  typeof value !== 'object'
    ? JSON.stringify(value)
    : Array.isArray(value)
      ? `[${value.map(flat).join(', ')}]`
      : `{ ${Object.entries(value)
          .map(([key, item]) => `${JSON.stringify(key)}: ${flat(item)}`)
          .join(', ')} }`;
const format = (value, before, fresh, indent = '', lead = 0) => {
  if (typeof value !== 'object') return JSON.stringify(value);
  const line = flat(value);
  if (before.includes(line) || (fresh && indent.length + lead + line.length <= 100)) return line;
  const list = Array.isArray(value);
  const items = Object.entries(value).map(([key, item]) => {
    const name = list ? '' : `${JSON.stringify(key)}: `;
    const isNew = fresh === true || (Array.isArray(fresh) && fresh.includes(key));
    return `${indent}  ${name}${format(item, before, isNew, `${indent}  `, name.length)}`;
  });
  return `${list ? '[' : '{'}\n${items.join(',\n')}\n${indent}${list ? ']' : '}'}`;
};
// Every file is written at the end, so that a failure while reading leaves the folder as it was;
// one while writing needs the folder restored, such as with git checkout, before a retry. The keys
// given are new, with all they hold.
const files = [];
const write = (file, value, fresh = []) =>
  files.push([file, `${format(value, raw(file), fresh)}\n`]);
// In double quotes where YAML would read the text otherwise, as GitHub and prettier do, and
// where it holds a line break, which the quotes keep.
const yaml = (text) =>
  /: | #|:$|\n|^[-?:,[\]{}#&*!|>'"%@`]/.test(text) ? JSON.stringify(text) : text;

const site = json('site.json');
const texts = Object.fromEntries(site.languages.map((tag) => [tag, json(`texts.${tag}.json`)]));
if (!texts[site.languages[0]].paths) throw new Error(`${dir} is migrated already`);
const apartments = site.apartments.map((slug) => ({ slug, ...json(`apartments/${slug}.json`) }));
const pages = [
  ...site.pages.map((key) => ({ key, id: key, file: `pages/${key}` })),
  ...apartments.flatMap(({ slug, pages = [] }) =>
    pages.map((key) => ({ key, id: `${slug}/${key}`, file: `pages/${slug}/${key}` })),
  ),
];

for (const [tag, { paths, descriptions, pages: names, ...rest }] of Object.entries(texts)) {
  const { book, confirmation, credits, apartment, home, hero, nav, anchors, map } = rest;
  rest.home = { ...home, description: descriptions.home };
  rest.apartment = { path: paths.apartments, ...apartment };
  rest.book = { title: names.book, path: paths.book, ...book };
  rest.confirmation = { title: names.confirmation, path: paths.confirmation, ...confirmation };
  rest.credits = {
    title: names.credits,
    path: paths.credits,
    ...(descriptions.credits && { description: descriptions.credits }),
    ...credits,
  };
  if (map) rest.map = { title: nav.location, anchor: anchors.location, ...map };
  rest.weeks = { title: nav.weeks, anchor: anchors.weeks, ...rest.weeks };
  const apartments = { title: nav.apartments, anchor: anchors.apartments };
  for (const key of ['location', 'weeks', 'apartments']) delete nav[key];
  for (const feature of site.features)
    feature.text = { ...feature.text, [tag]: hero.features[feature.key] };
  for (const entry of site.amenities)
    if (entry.area) entry.name = { ...entry.name, [tag]: rest.amenities.areas[entry.area] };
  delete hero.features;
  delete rest.amenities.areas;
  delete rest.anchors;
  for (const name of ['winter', 'summer']) {
    if (hero[name] === undefined) continue;
    const season = site.seasons[name].hero;
    site.seasons[name].hero = { file: season.file, alt: { ...season.alt, [tag]: hero[name] } };
    if (season.credit) site.seasons[name].hero.credit = season.credit;
    delete hero[name];
  }
  const titles = { credits: names.credits };
  for (const { key, id, file } of pages) {
    const name = `${file}.${tag}.md`;
    const markdown = readFileSync(join(dir, name), 'utf8');
    if (markdown.startsWith('---')) throw new Error(`${name} has its lines at the top already`);
    // The title as the build reads it, which a link without its own text shows.
    titles[id] = readPage(name, `---\npath: ${paths[key]}\n---\n${markdown}`, '').title;
    const head = [
      `path: ${paths[key]}`,
      ...(descriptions[id] ? [`description: ${yaml(descriptions[id])}`] : []),
    ];
    files.push([name, `---\n${head.join('\n')}\n---\n\n${markdown}`]);
  }
  // A link keeps its text where that is not its page's title.
  for (const part of ['header', 'footer'])
    site[part] = site[part].map((entry) => {
      const page = entry.page ?? entry;
      if (names[page] === titles[page]) return entry;
      return { page, link: { ...entry.link, [tag]: names[page] } };
    });
  // The apartments section's block after the free weeks', as the page has them.
  write(
    `texts.${tag}.json`,
    Object.fromEntries(
      Object.entries(rest).flatMap((entry) =>
        entry[0] === 'weeks' ? [entry, ['apartments', apartments]] : [entry],
      ),
    ),
  );
}
site.features = site.features.map(({ icon, text }) => ({ icon, text }));
site.amenities = site.amenities.map(({ area, name, ...entry }) =>
  area ? { name, ...entry } : entry,
);
write('site.json', site, ['header', 'footer']);
for (const [file, text] of files) writeFileSync(join(dir, file), text);
console.log(`Migrated ${dir}; format it with prettier if the deployment uses it.`);
