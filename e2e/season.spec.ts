import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const axe = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations;
const season = (page: Page) => page.locator('html').getAttribute('data-season');
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('season'));
// The glide and the fades have ended, so axe measures the final colours.
const settled = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
const store = (page: Page, value: string) =>
  page.addInitScript((v) => localStorage.setItem('season', v), value);

// The demo: winter from 1 September, summer from 1 April. Noon, so no time zone moves the day.
const november = new Date(2026, 10, 16, 12);
const july = new Date(2027, 6, 1, 12);

// Switches by clicking the season's side of the pill, once the application has started.
async function switchTo(page: Page, name: 'winter' | 'summer') {
  await expect(page.locator('html')).toHaveAttribute('data-started', '');
  await page.locator(`.season-switch label[data-for=${name}]`).click();
  await expect(page.locator('html')).toHaveAttribute('data-season', name);
}

test(
  'the season follows the date, on server-rendered and prerendered pages',
  { tag: '@any-engine' },
  async ({ page }) => {
    await page.clock.setFixedTime(july);
    for (const path of ['/de', '/de/bildnachweis']) {
      await page.goto(path);
      expect(await season(page)).toBe('summer');
    }
    await page.clock.setFixedTime(november);
    await page.goto('/en');
    expect(await season(page)).toBe('winter');
    await expect(page.getByRole('radio', { name: 'Winter' })).toBeChecked();
  },
);

test('the season is chosen before the application starts', async ({ page }) => {
  await page.clock.setFixedTime(july);
  // Hold the application's scripts back: only the inline script in the head runs.
  await page.route(/\/(main|chunk)-[\w-]+\.js$/, () => undefined);
  // Module scripts hold DOMContentLoaded back, so wait for the answer only.
  await page.goto('/de', { waitUntil: 'commit' });
  await expect(page.locator('html')).toHaveAttribute('data-season', 'summer');
  await expect(page.locator('html')).toHaveAttribute('data-script', '');
  // The server checked winter by its own date; the pill must show summer all the same.
  await expect(page.locator('label[data-for=summer] .season-name')).toHaveCSS('opacity', '1');
  await expect(page.locator('label[data-for=winter] .season-name')).toHaveCSS('opacity', '0');
  await expect(page.getByRole('img', { name: /Almwiese/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /Glemmtal/ })).toBeHidden();
});

test('one click before the application starts is not lost', async ({ page }) => {
  await page.clock.setFixedTime(november);
  const { promise: held, resolve: release } = Promise.withResolvers<void>();
  await page.route(/\/main-[\w-]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/de', { waitUntil: 'commit' });
  await page.locator('.season-switch label[data-for=summer]').click();
  release();
  await expect(page.locator('html')).toHaveAttribute('data-season', 'summer');
  await expect.poll(() => stored(page)).toContain('summer-2027');
});

// The server checks its own day's season. When the script chooses the other one, the radio
// the visitor clicks is still checked from the server, so the click brings no change event.
test('a click on the season the server checked is not lost either', async ({ page, request }) => {
  const served = (await (await request.get('/de')).text()).match(/data-season="(\w+)"/)![1];
  const other = served === 'winter' ? 'summer' : 'winter';
  await page.clock.setFixedTime(other === 'summer' ? july : november);
  const { promise: held, resolve: release } = Promise.withResolvers<void>();
  await page.route(/\/main-[\w-]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/de', { waitUntil: 'commit' });
  await expect(page.locator('html')).toHaveAttribute('data-season', other);
  await page.locator(`.season-switch label[data-for=${served}]`).click();
  release();
  await expect(
    page.getByRole('radio', { name: served === 'winter' ? 'Winter' : 'Sommer' }),
  ).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-season', served);
});

test('without JavaScript the header keeps its ground over the hero', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/de');
  const ground = await page
    .locator('app-header')
    .evaluate((header) => getComputedStyle(header).backgroundColor);
  expect(ground).not.toBe('rgba(0, 0, 0, 0)');
  await context.close();
});

test(
  'a switch changes the page, is remembered, and wins over the date',
  { tag: '@any-engine' },
  async ({ page }) => {
    await page.clock.setFixedTime(november);
    await page.goto('/de');
    await expect(page.getByRole('img', { name: /Glemmtal/ })).toBeVisible();
    await switchTo(page, 'summer');
    await expect(page.getByRole('img', { name: /Almwiese/ })).toBeVisible();
    await expect(page.getByRole('img', { name: /Glemmtal/ })).toBeHidden();
    await expect(page.getByRole('radio', { name: 'Sommer' })).toBeChecked();
    expect(JSON.parse((await stored(page))!)).toEqual({ season: 'summer-2027', on: '2026-11-16' });

    // Another page, and the other language, open in the chosen season.
    await page.goto('/en/picture-credits');
    expect(await season(page)).toBe('summer');
    await expect(page.getByRole('radio', { name: 'Summer' })).toBeChecked();
  },
);

test('the switch works by keyboard', async ({ page }) => {
  await page.clock.setFixedTime(november);
  await page.goto('/en');
  await expect(page.locator('html')).toHaveAttribute('data-started', '');
  await page.getByRole('radio', { name: 'Winter' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('html')).toHaveAttribute('data-season', 'summer');
  await expect(page.getByRole('radio', { name: 'Summer' })).toBeFocused();
  await settled(page);
  expect(await axe(page)).toEqual([]);
});

test('a switch on a scrolled page keeps its place, and focus in the page lands below the header', async ({
  page,
}) => {
  await page.clock.setFixedTime(november);
  // Without motion a scroll to reveal the focus would be instant, so the place is read at once:
  // after a switch WebKit's software rendering can take seconds to play its transitions out.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const at = () => page.evaluate(() => Math.round(window.scrollY));
  const scrollTo = (top: number) =>
    page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), top);
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/en');
    // The first navigation restores the scroll position, so the page is scrolled after it.
    await expect(page.locator('html')).toHaveAttribute('data-started', '');
    await scrollTo(832);
    expect(await at()).toBe(832);
    // By the pointer at the label's place: a locator's click would first scroll it into view
    // itself, which WebKit does even for the sticky header.
    const box = (await page.locator('.season-switch label[data-for=summer]').boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('html')).toHaveAttribute('data-season', 'summer');
    expect(await at(), `click at ${width}`).toBe(832);

    await page.getByRole('radio', { name: 'Summer' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('html')).toHaveAttribute('data-season', 'winter');
    expect(await at(), `keyboard at ${width}`).toBe(832);

    // A control in the page that lies under the header comes out below it when focused.
    const control = page.getByRole('link', { name: 'See the free weeks' });
    const top = await control.evaluate((element) => element.getBoundingClientRect().top);
    await scrollTo((await at()) + top - 20);
    await control.focus();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.activeElement!.getBoundingClientRect().top >=
            document.querySelector('app-header')!.getBoundingClientRect().bottom,
        ),
      )
      .toBe(true);
  }
});

test(
  'a link that names a season wins and lasts for the visit',
  { tag: '@any-engine' },
  async ({ page }) => {
    await page.clock.setFixedTime(november);
    await store(page, JSON.stringify({ season: 'winter-2026', on: '2026-11-15' }));
    await page.goto('/de?season=summer');
    expect(await season(page)).toBe('summer');
    await expect.poll(() => stored(page)).toContain('summer-2027');

    // A switch takes the link's season out of the address, or a reload would bring it back.
    await switchTo(page, 'winter');
    await expect(page).toHaveURL('/de');
    await page.reload();
    expect(await season(page)).toBe('winter');
  },
);

test(
  'the tab shows the season’s icon, from the server on and after a switch',
  { tag: '@any-engine' },
  async ({ page, request }) => {
    const served = await (await request.get('/en')).text();
    const name = served.match(/data-season="(\w+)"/)![1] as 'winter' | 'summer';
    const other = name === 'winter' ? 'summer' : 'winter';
    expect(served).toMatch(new RegExp(`<link rel="icon"[^>]* href="/pictures/icon-${name}.svg"`));
    const file = await request.get(`/pictures/icon-${name}.svg`);
    expect(file.headers()['content-type']).toContain('image/svg+xml');

    // The head script takes the other season's icon before the application starts.
    const icon = page.locator('link[rel=icon]');
    await page.route(/\/(main|chunk)-[\w-]+\.js$/, () => undefined);
    await page.goto(`/en?season=${other}`, { waitUntil: 'commit' });
    await expect(icon).toHaveAttribute('href', `/pictures/icon-${other}.svg`);
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    await page.goto(`/en?season=${other}`);
    await switchTo(page, name);
    await expect(icon).toHaveAttribute('href', `/pictures/icon-${name}.svg`);
    await expect(icon).toHaveCount(1);
  },
);

test(
  'a stored choice ends after 30 days, or when its season is no longer shown',
  { tag: '@any-engine' },
  async ({ page }) => {
    await page.clock.setFixedTime(november);
    await store(page, JSON.stringify({ season: 'summer-2027', on: '2026-10-17' }));
    await page.goto('/de');
    expect(await season(page)).toBe('summer');

    await page.clock.setFixedTime(new Date(2026, 10, 17, 12));
    await page.reload();
    expect(await season(page)).toBe('winter');
    await expect.poll(() => stored(page)).toBeNull();
  },
);

test('a summer chosen in August is over in September', { tag: '@any-engine' }, async ({ page }) => {
  await page.clock.setFixedTime(november);
  await store(page, JSON.stringify({ season: 'summer-2026', on: '2026-08-20' }));
  await page.goto('/de');
  expect(await season(page)).toBe('winter');
});

test('only the shown season’s photo is fetched, the other one on approach', async ({ page }) => {
  const photos: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/pictures/hero/')) photos.push(path.split('.')[0]);
  });
  await page.clock.setFixedTime(november);
  await page.goto('/de');
  // Not networkidle, which Firefox under load may not reach in time.
  await expect(page.locator('html')).toHaveAttribute('data-started', '');
  await expect(page.locator('.hero-photo[data-for=winter] img')).toHaveJSProperty('complete', true);
  expect(photos).toHaveLength(1);
  expect(photos[0]).toMatch(/^\/pictures\/hero\/hero-winter-/);
  // The other season's in the same form, the whole photo or its crop.
  const form = (path: string) => path.includes('-portrait-');
  const summer = page.getByRole('radio', { name: 'Sommer' });
  const loaded = page.waitForResponse(/\/pictures\/hero\/hero-summer-/);
  await summer.focus();
  await (await loaded).finished();
  await expect.poll(() => photos[1]).toMatch(/^\/pictures\/hero\/hero-summer-/);
  expect(form(photos[1])).toBe(form(photos[0]));
  // Turned once the first has loaded, the next approach fetches the other form; the shown photo
  // changes form as well.
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width: height, height: width });
  await page.getByRole('radio', { name: 'Winter' }).focus();
  await summer.focus();
  const summers = () => photos.filter((path) => path.startsWith('/pictures/hero/hero-summer-'));
  await expect.poll(() => summers().length).toBe(2);
  expect(form(summers()[1])).toBe(!form(summers()[0]));
});

test('the hero shows its crop upright and the whole photo turned, each wide enough', async ({
  page,
}) => {
  await page.clock.setFixedTime(november);
  const photo = page.locator('.hero-photo[data-for=winter] img');
  // The file shown, and whether it is as wide as the photo is drawn, or the widest there is. Its
  // width is in its name: naturalWidth is corrected by the srcset's density.
  const shown = () =>
    photo.evaluate((image: HTMLImageElement) => {
      const file = image.currentSrc.split('/').pop()!.split('.')[0];
      const set = file.includes('-portrait-')
        ? image.parentElement!.querySelector('source')!.srcset
        : image.srcset;
      const widths = set.split(', ').map((candidate) => parseInt(candidate.split(' ')[1]));
      const box = image.getBoundingClientRect();
      const shape = image.naturalWidth / image.naturalHeight;
      const drawn = Math.max(box.width, box.height * shape) * devicePixelRatio;
      return {
        file,
        sharp:
          image.complete &&
          parseInt(file.split('-').pop()!) >= Math.min(drawn, ...widths.slice(-1)) - 1,
      };
    });
  for (const [width, height, file] of [
    [390, 844, /^hero-winter-portrait-/],
    [844, 390, /^hero-winter-\d+$/],
    [320, 568, /^hero-winter-portrait-/],
    // A hero taller than the screen, under the card.
    [568, 320, /^hero-winter-\d+$/],
  ] as const) {
    await page.setViewportSize({ width, height });
    if (width === 390) await page.goto('/en');
    await expect.poll(async () => (await shown()).file).toMatch(file);
    await expect.poll(async () => (await shown()).sharp).toBe(true);
  }
  await expect(photo).toHaveAttribute('alt', /snowy Glemm valley/);
});

test('both seasons pass axe; the switch keeps its width, the accent part fits the name', async ({
  page,
}) => {
  await page.clock.setFixedTime(november);
  await page.goto('/de');
  const width = async () => (await page.locator('.season-switch').boundingBox())!.width;
  // The chosen label carries the accent. Its width against the sum of its padding, icon, gap
  // and name: a label stretched to the other season's longer name would be wider.
  const accent = (name: 'winter' | 'summer') =>
    page.locator(`.season-switch label[data-for=${name}]`).evaluate((label) => {
      const style = getComputedStyle(label);
      const parts = [label.querySelector('ng-icon')!, label.querySelector('.season-name')!];
      const content =
        parseFloat(style.paddingLeft) +
        parseFloat(style.paddingRight) +
        parseFloat(style.columnGap) +
        parts.reduce((sum, part) => sum + part.getBoundingClientRect().width, 0);
      return { width: label.getBoundingClientRect().width, content };
    });
  const before = await width();
  const winter = await accent('winter');
  expect(winter.width).toBeCloseTo(winter.content, 0);
  expect(await axe(page)).toEqual([]);
  await switchTo(page, 'summer');
  await settled(page);
  expect(await width()).toBe(before);
  const summer = await accent('summer');
  expect(summer.width).toBeCloseTo(summer.content, 0);
  // The demo's names differ in length, so the two accent parts do too.
  expect(Math.abs(summer.width - winter.width)).toBeGreaterThan(4);
  expect(await axe(page)).toEqual([]);
});

// One test per language, for the time of four full-page scans.
for (const [path, names] of [
  ['/de', ['Winter', 'Sommer']],
  ['/en', ['Winter', 'Summer']],
] as const)
  test(`the switch shows icons where room is short, its radios keep names, ${path}`, async ({
    page,
  }) => {
    await page.goto(path);
    for (const name of ['winter', 'summer'] as const) {
      await switchTo(page, name);
      await settled(page);
      for (const width of [320, 359, 360, 384, 1023, 1024, 1151, 1152]) {
        await page.setViewportSize({ width, height: 700 });
        const place = `${path} in ${name} at ${width}`;
        const chosen = page.locator(`.season-switch label[data-for=${name}] .season-name`);
        // Icons only below 22.5rem, and from 64rem, where the header's links show, to 72rem.
        expect((await chosen.boundingBox())!.width > 1, place).toBe(
          (width >= 360 && width < 1024) || width >= 1152,
        );
        for (const [index, radio] of ['winter', 'summer'].entries()) {
          await expect(page.getByRole('radio', { name: names[index] }), place).toHaveValue(radio);
        }
        if (width === 320) expect(await axe(page), place).toEqual([]);
      }
    }
  });

test('the picture credits name each photo’s author, source and licence', async ({ page }) => {
  await page.goto('/en/picture-credits');
  await expect(page.getByRole('link', { name: 'Saalbach (8450786397).jpg' })).toHaveAttribute(
    'href',
    'https://commons.wikimedia.org/wiki/File:Saalbach_(8450786397).jpg',
  );
  await expect(page.getByText('Ian Gratton')).toBeVisible();
  // The changes follow the title, outside its link.
  await expect(page.getByText('(cropped, scaled down)')).toHaveCount(2);
  await expect(page.getByRole('link', { name: 'CC BY-SA 4.0' })).toHaveAttribute(
    'href',
    'https://creativecommons.org/licenses/by-sa/4.0',
  );
  expect(await axe(page)).toEqual([]);
});

test(
  'a site with a single season has no switch and no credits',
  { tag: '@any-engine' },
  async ({ page }) => {
    const other = 'http://localhost:4002';
    await page.clock.setFixedTime(november);
    await store(page, JSON.stringify({ season: 'winter-2026', on: '2026-11-15' }));
    await page.goto(`${other}/it?season=winter`);
    expect(await season(page)).toBe('summer');
    await expect(page.getByRole('radiogroup')).toHaveCount(0);
    await expect(page.getByRole('img', { name: /sfumatura/ })).toBeVisible();
    await expect(page.locator('link[rel=icon]')).toHaveAttribute('href', '/pictures/icon.svg');
    await expect.poll(() => stored(page)).toBeNull();

    await page.goto(`${other}/it/crediti`);
    await expect(page.getByText('Questo sito non mostra foto di altri.')).toBeVisible();
  },
);

test('the hero fills the first screen, and the jump to the weeks ends it behind the header', async ({
  page,
}) => {
  await page.goto('/en');
  const header = page.locator('app-header');
  await expect(header).toHaveAttribute('data-over', '');
  const card = (await page.locator('.hero-copy').boundingBox())!;
  const height = page.viewportSize()!.height;
  expect(card.y + card.height).toBeLessThanOrEqual(height);
  expect(card.y + card.height).toBeGreaterThan(height / 2);

  await expect(page.locator('html')).toHaveAttribute('data-started', '');
  // Leaving the hero, the header's ground fades in, and changes at once with reduced motion.
  // Read at once: headless WebKit's next frame may come after the fade has ended.
  const watch = () =>
    header.evaluate((element) => {
      (window as unknown as { faded: Promise<boolean> }).faded = new Promise((resolve) => {
        const observer = new MutationObserver(() => {
          if (element.hasAttribute('data-over')) return;
          observer.disconnect();
          resolve(element.getAnimations().length > 0);
        });
        observer.observe(element, { attributeFilter: ['data-over'] });
      });
    });
  const faded = () => page.evaluate(() => (window as unknown as { faded: Promise<boolean> }).faded);
  await watch();
  await page.getByRole('link', { name: 'See the free weeks' }).click();
  await expect(page).toHaveURL('/en#free-weeks');
  await expect(header).not.toHaveAttribute('data-over');
  expect(await faded()).toBe(true);
  // The header covers the hero's last strip: the photo ends within it, its heading below it.
  // Once the jump has ended: an instant scroll during its glide would leave its last step to it.
  const behind = () =>
    page.evaluate(async () => {
      const y = scrollY;
      const frame = () => new Promise((done) => requestAnimationFrame(done));
      await frame();
      await frame();
      const hero = document.querySelector('.hero')!.getBoundingClientRect().bottom;
      const { top, bottom } = document.querySelector('app-header')!.getBoundingClientRect();
      return scrollY === y && hero > top && hero <= bottom + 1;
    });
  await expect.poll(behind).toBe(true);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await expect(header).toHaveAttribute('data-over', '');
  await watch();
  await page.evaluate(() => scrollTo({ top: 300, behavior: 'instant' }));
  expect(await faded()).toBe(false);
});

test('over the hero the header takes its ground while the menu is open', async ({ page }) => {
  const header = page.locator('app-header');
  const ground = () => header.evaluate((element) => getComputedStyle(element).backgroundColor);
  for (const width of [320, 768]) {
    for (const season of ['winter', 'summer']) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto(`/en?season=${season}`);
      await expect(header).toHaveAttribute('data-over', '');
      // Found by place: while the sheet is open, the page behind it has no names.
      const menu = page.locator('.header-narrow > button');
      await expect(page.locator('html')).toHaveAttribute('data-started', '');
      await menu.click();
      await expect(menu).toHaveAttribute('aria-expanded', 'true');
      await expect(header).not.toHaveAttribute('data-over');
      await expect.poll(ground).not.toBe('rgba(0, 0, 0, 0)');
      await page.keyboard.press('Escape');
      await expect(menu).toHaveAttribute('aria-expanded', 'false');
      await expect(header).toHaveAttribute('data-over', '');
    }
  }
});
