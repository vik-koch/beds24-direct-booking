import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { open as openMenu } from './header';

const panel = (page: Page) => page.locator('.panel');
// Controls used before the application has started are outside what the site supports, and
// data-smooth cannot tell: the head's script sets it before Angular runs.
async function open(page: Page, path: string) {
  const response = await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('data-started', '');
  return response;
}
// The shown season, and not one leaving after a change, and its shown month.
const season = (page: Page) => page.locator('.panel-season:visible:not([data-leaving])');
const month = (page: Page) => season(page).locator('.month[data-current]:not([data-leaving])');
const chosen = (page: Page) => month(page).locator('[aria-selected=true]');
const monthName = (page: Page) => month(page).locator('.month-name');

const next = (page: Page) => season(page).getByRole('button', { name: /Nächster|Next|successivo/ });
// German money, as the page writes it: "€ 1.669,50", "€ 49".
const amount = (text: string) => Number(text.replace(/[^\d,]/g, '').replace(',', '.'));
const euro = (value: number) => {
  const digits = Number.isInteger(value) ? 0 : 2;
  return new Intl.NumberFormat('de-AT', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
};

// The server dates the seasons by today, and the season shown by date may have no week left.
// The simulator prices every season ahead of today, so the next season always has free weeks:
// tests that need them open the page in it.
async function openNext(page: Page, path: string) {
  await open(page, path);
  const later = await page.locator('.panel-season').last().getAttribute('data-for');
  if ((await page.locator('html').getAttribute('data-season')) !== later)
    await open(page, `${path}${path.includes('?') ? '&' : '?'}season=${later}`);
}

// The next month, once shown: until then a count or a click still finds the month before, whose
// cells a click would wait on after they have gone.
async function toNext(page: Page) {
  const shown = await monthName(page).innerText();
  await next(page).click();
  await expect(monthName(page)).not.toHaveText(shown);
}

// The first month of the shown season with a free week of its own, and that week's cell.
async function firstFree(page: Page) {
  for (let i = 0; i < 12; i++) {
    const free = month(page).locator('.week:not(.full, .outside) [role=gridcell]');
    if (await free.count()) return free.first();
    await toNext(page);
  }
  throw new Error('no free week in the season');
}

async function pickCount(page: Page, id: 'adults' | 'children', value: number) {
  await page.locator(`#${id}`).click();
  await page.getByRole('option', { name: String(value), exact: true }).click();
  await expect(page.locator(`#${id}`)).toHaveText(String(value));
}

// A child's age, by its text.
async function pickAge(page: Page, child: number, age: string) {
  await page.locator(`#child-${child}`).click();
  await page.getByRole('option', { name: age, exact: true }).click();
  await expect(page.locator(`#child-${child}`)).toHaveText(age);
}

const options = async (page: Page, id: 'adults' | 'children') => {
  await page.locator(`#${id}`).click();
  await expect(page.getByRole('listbox')).toBeVisible();
  const names = await page.getByRole('option').allInnerTexts();
  await page.keyboard.press('Escape');
  return names.map((name) => Number(name.trim()));
};

// The language menu's link to the English page, which carries the address's query.
async function englishLink(page: Page) {
  await openMenu(page, 'Sprache: Deutsch');
  const href = await page.getByRole('link', { name: 'English' }).getAttribute('href');
  await page.keyboard.press('Escape');
  return href;
}

test(
  'a week and the guests make the total, and the button takes them on to booking',
  { tag: '@any-engine' },
  async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openNext(page, '/de/wohnungen/laerche');
    await expect(
      panel(page).getByRole('button', { name: 'Erst eine Woche wählen' }),
    ).toBeDisabled();
    await expect(panel(page).locator('.from:visible')).toHaveText(/ab €\s[\d.,]+ pro Woche/);
    const week = await firstFree(page);
    const price = amount(await week.innerText());
    await week.click();
    await expect(week).toHaveAttribute('aria-selected', 'true');
    const total = panel(page).locator('.outcome:visible .total');
    await expect(total.locator('div').nth(1)).toHaveText(
      /Ortstaxe\s*2 Erwachsene × 7 Nächte × €\s3,50\s*€\s49/,
    );
    await expect(total.locator('.sum dd')).toHaveText(euro(price + 49));

    await pickCount(page, 'adults', 3);
    await pickCount(page, 'children', 1);
    await pickAge(page, 1, '5 Jahre');
    await expect(total.locator('div').nth(1)).toContainText('3 Erwachsene × 7 Nächte');
    await expect(total.locator('.sum dd')).toHaveText(euro(price + 73.5));
    // The address keeps the choice, so a reload shows it again.
    await expect(page).toHaveURL(/adults=3&child=5/);
    const kept = new URL(page.url()).searchParams;
    expect(kept.get('arrival')).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(kept.has('departure')).toBe(false);
    expect(kept.has('season')).toBe(false);
    // So does the other language's link.
    const english = new URL((await englishLink(page))!, 'http://localhost');
    expect(english.search).toBe(new URL(page.url()).search);
    await page.reload();
    await expect(page.locator('#adults')).toHaveText('3');
    await expect(page.locator('#children')).toHaveText('1');
    await expect(page.locator('#child-1')).toHaveText('5 Jahre');
    await expect(chosen(page)).toHaveCount(1);

    const link = panel(page).getByRole('link', { name: 'Weiter zur Buchung' });
    const href = new URL((await link.getAttribute('href'))!, 'http://localhost');
    expect(href.pathname).toBe('/de/wohnungen/laerche/buchen');
    expect([...href.searchParams.keys()]).toEqual(['arrival', 'adults', 'child']);
    expect(href.searchParams.get('arrival')).toBe(kept.get('arrival'));
    expect(href.searchParams.get('adults')).toBe('3');
    expect(href.searchParams.get('child')).toBe('5');
  },
);

test(
  'the counts offer what one of the apartments takes, and more adults make room by fewer children',
  { tag: '@any-engine' },
  async ({ page }) => {
    // Lärche's panel offers every apartment's range, the largest one's total of six (Ahorn) and a
    // baby: up to six adults, and beside two adults up to five children.
    await openNext(page, '/de/wohnungen/laerche');
    expect(await options(page, 'adults')).toEqual([1, 2, 3, 4, 5, 6]);
    expect(await options(page, 'children')).toEqual([0, 1, 2, 3, 4, 5]);
    await pickCount(page, 'adults', 1);
    await pickCount(page, 'children', 4);
    await pickAge(page, 2, '9 Jahre');
    await pickCount(page, 'adults', 4);
    await expect(page.locator('#children')).toHaveText('3');
    expect(await options(page, 'children')).toEqual([0, 1, 2, 3]);
    // Fewer children keep the ages of those left, and more start unset.
    await pickCount(page, 'children', 1);
    await pickCount(page, 'children', 2);
    await expect(page.locator('.age button')).toHaveText(['Alter?', 'Alter?'], {
      useInnerText: true,
    });
    await pickCount(page, 'children', 0);
    await pickCount(page, 'children', 3);
    await pickAge(page, 2, '9 Jahre');
    await pickCount(page, 'children', 2);
    await expect(page.locator('.age button')).toHaveText(['Alter?', '9 Jahre'], {
      useInnerText: true,
    });
    await expect(page.locator('#children')).toHaveAccessibleName('Kinder');
    await expect(page.locator('#child-2')).toHaveAccessibleName('Alter von Kind 2');

    // Zirbe's room asks Beds24 for no children: they count, and are taxed, as adults. The second
    // site's Vista is that room, in a season of a whole year that always has free weeks.
    await open(page, 'http://localhost:4002/it/appartamenti/vista');
    await pickCount(page, 'adults', 1);
    await pickCount(page, 'children', 1);
    await (await firstFree(page)).click();
    await expect(panel(page).locator('.outcome:visible .total')).toContainText(
      'Tassa di soggiorno 2 ospiti × 7 notti',
    );
  },
);

test(
  'an address over the limits opens at them, and an arrival from the list is chosen',
  { tag: '@any-engine' },
  async ({ page }) => {
    // What the largest apartment takes, six, and a baby beside them.
    const nine = '&child=5'.repeat(9);
    await open(page, `/de/wohnungen/laerche?adults=9${nine}`);
    await expect(page.locator('#adults')).toHaveText('6');
    await expect(page.locator('#children')).toHaveText('1');
    await expect(page).toHaveURL(/\?adults=6&child=5$/);
    await open(page, `/de/wohnungen/laerche?adults=0${nine}`);
    await expect(page.locator('#adults')).toHaveText('1');
    await expect(page.locator('#children')).toHaveText('6');

    // A week in a later month, as the free-weeks list links it.
    await openNext(page, '/de/wohnungen/laerche');
    await toNext(page);
    const week = await firstFree(page);
    const name = await monthName(page).innerText();
    await week.click();
    await expect(page).toHaveURL(/arrival=\d{4}-\d\d-\d\d/);
    const arrival = new URL(page.url()).searchParams.get('arrival')!;
    await open(page, `/de/wohnungen/laerche?arrival=${arrival}`);
    await expect(monthName(page)).toHaveText(name);
    await expect(chosen(page)).toHaveCount(1);
    await expect(panel(page).getByRole('link', { name: 'Weiter zur Buchung' })).toBeVisible();
    // A link's departure is not read: a mismatched one shows the week from its arrival, and leaves
    // the address.
    await open(page, `/de/wohnungen/laerche?arrival=${arrival}&departure=${plus(arrival, 1)}`);
    await expect(page).not.toHaveURL(/departure=/);
    await expect(monthName(page)).toHaveText(name);
    await expect(chosen(page)).toHaveCount(1);
    const book = new URL(
      (await panel(page).getByRole('link', { name: 'Weiter zur Buchung' }).getAttribute('href'))!,
      'http://localhost',
    );
    expect(book.searchParams.get('arrival')).toBe(arrival);
    expect(book.searchParams.has('departure')).toBe(false);
    // A week that is not free is not chosen.
    await open(page, '/de/wohnungen/laerche?arrival=2020-01-04&departure=2020-01-11');
    await expect(panel(page).locator('[aria-selected=true]')).toHaveCount(0);
  },
);

test('the calendar shows the list’s month and week, at the same height', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openNext(page, '/de/wohnungen/laerche');
  const week = await firstFree(page);
  const name = await monthName(page).innerText();
  const height = await month(page)
    .locator('..')
    .evaluate((box) => box.offsetHeight);
  await week.click();
  await expect(page).toHaveURL(/arrival=\d{4}-\d\d-\d\d/);
  const arrival = new URL(page.url()).searchParams.get('arrival')!;
  await page.locator('app-booking-panel .views').getByTitle('Kalender').click();
  await expect(monthName(page)).toHaveText(name);
  expect(
    await month(page)
      .locator('..')
      .evaluate((box) => box.offsetHeight),
  ).toBe(height);
  const day = Number(arrival.slice(8));
  const start = chosen(page);
  await expect(start).toHaveText(String(day));
  // The band runs from the arrival to the departure, its ends under their circles.
  await expect(month(page).locator('.band-start')).toHaveCount(1);
  expect(await month(page).locator('.in-band').count()).toBeGreaterThanOrEqual(
    Math.min(6, new Date(Date.UTC(2000, Number(arrival.slice(5, 7)), 0)).getUTCDate() - day),
  );
  // A free week's first day is named with its stay and price, another day with its date.
  await expect(start).toHaveAttribute('aria-label', /^Samstag,\s.+\s–\sSamstag,\s.+, €\s/);
  await expect(month(page).locator('.day:not(:has(.start))').first()).toHaveAttribute(
    'aria-label',
    /^\d+\. \p{L}+(, belegt)?$/u,
  );
  // Six weeks in both views, the days of the months around half seen.
  await expect(month(page).locator('[role=row]')).toHaveCount(7);
  await page.locator('app-booking-panel .views').getByTitle('Liste').click();
  await expect(month(page).locator('.week [aria-selected=true]')).toHaveCount(1);
});

test('the months page by their buttons, slide in from their side and keep the focus', async ({
  page,
}) => {
  await openNext(page, '/en/apartments/laerche');
  const back = page
    .locator('.panel-season:visible')
    .getByRole('button', { name: 'Previous month' });
  // The season opens on its first month with a free week, which may be a later one.
  while (await back.isEnabled()) {
    const shown = await monthName(page).innerText();
    await back.click();
    await expect(monthName(page)).not.toHaveText(shown);
  }
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  const first = await monthName(page).innerText();
  // The months' own moves, not their names', which move against them to stay in place.
  const moves = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .map((one) => one.effect as KeyframeEffect)
        .filter((effect) => effect.target!.matches('.month'))
        .map((effect) => effect.getKeyframes()[0]['translate'])
        .filter(Boolean),
    );
  // The guests' place in the panel, every frame of a move in each view.
  const below = () =>
    page.evaluate(
      () =>
        new Promise<number[]>((done) => {
          const guests = document.querySelector('.guests')!;
          const card = document.querySelector('.panel')!;
          const tops = new Set<number>();
          const frame = (left: number) => {
            tops.add(
              Math.round(guests.getBoundingClientRect().top - card.getBoundingClientRect().top),
            );
            if (left) requestAnimationFrame(() => frame(left - 1));
            else done([...tops]);
          };
          frame(30);
        }),
    );
  const width = await panel(page).evaluate((card) => card.offsetWidth);
  const moved = below();
  await next(page).click();
  // The new month comes in from beyond the card's edge.
  await expect.poll(moves).toEqual(['0px', `${width}px`]);
  expect(await moved).toHaveLength(1);
  await expect(monthName(page)).not.toHaveText(first);
  await page.locator('app-booking-panel .views').getByTitle('Calendar').click();
  const paged = below();
  await back.click();
  expect(await paged).toHaveLength(1);
  await next(page).click();
  await expect(back).toBeEnabled();
  // By keyboard to the season's last month: there the focus moves to the other button.
  await next(page).focus();
  // Each press waits for its month: until then the button still shows the month before.
  for (let i = 0; i < 12 && (await next(page).isEnabled()); i++) {
    const shown = await monthName(page).innerText();
    await page.keyboard.press('Enter');
    await expect(monthName(page)).not.toHaveText(shown);
  }
  await expect(next(page)).toBeDisabled();
  await expect(back).toBeFocused();
});

test('the week, the view and the guests can be chosen by keyboard alone', async ({ page }) => {
  await openNext(page, '/de/wohnungen/laerche');
  await firstFree(page);
  // The view: two radios, one tab stop.
  await page.getByRole('radio', { name: 'Liste' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Kalender' })).toBeChecked();
  await expect(month(page).locator('.calendar')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(month(page).locator('.week').first()).toBeVisible();
  // The month's weeks are one tab stop after the month's buttons; Space and Enter choose a
  // week and, on the chosen one, choose none. A booked week is passed by.
  const focused = month(page).locator('[role=gridcell]:focus');
  for (let i = 0; i < 6 && !(await focused.count()); i++) await page.keyboard.press('Tab');
  await expect(focused).toHaveCount(1);
  const passed = () => page.evaluate(() => document.activeElement!.closest('.full, .outside'));
  // The grid moves the focus a frame after the key, so each step waits for it.
  for (let i = 0; i < 6 && (await passed()); i++) {
    const from = await focused.getAttribute('data-date');
    await page.keyboard.press('ArrowDown');
    await expect(focused).not.toHaveAttribute('data-date', from!);
  }
  await page.keyboard.press('Space');
  await expect(focused).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(chosen(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/arrival=/);
  await page.keyboard.press('Enter');
  await expect(focused).toHaveAttribute('aria-selected', 'true');
  await expect(panel(page).getByRole('link', { name: 'Weiter zur Buchung' })).toBeVisible();
  // Booked weeks and plain days can be reached, but Tab enters a month again at its chosen
  // week: in the calendar, where the chosen day always has another beside it.
  const pick = await focused.getAttribute('data-date');
  await page.getByRole('radio', { name: 'Liste' }).focus();
  await page.keyboard.press('ArrowRight');
  // Tab only once the calendar is there, or it would go through the list's cells.
  await expect(month(page).locator('.calendar')).toBeVisible();
  for (let i = 0; i < 6 && !(await focused.count()); i++) await page.keyboard.press('Tab');
  await expect(focused).toHaveAttribute('data-date', pick!);
  await page.keyboard.press('ArrowLeft');
  await expect(focused).not.toHaveAttribute('data-date', pick!);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(focused).toHaveAttribute('data-date', pick!);
  // Page Down shows the next month, at the same place.
  const first = await monthName(page).innerText();
  await page.keyboard.press('PageDown');
  await expect(monthName(page)).not.toHaveText(first);
  await expect(focused).toHaveCount(1);
  // The counts: Enter opens, the arrows move, Enter chooses.
  await page.locator('#adults').focus();
  await page.keyboard.press('Enter');
  // The list shows at once and marks its current option a render later.
  await expect(page.locator('#adults')).toHaveAttribute('aria-activedescendant', /./);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('#adults')).toHaveText('3');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(page.locator('#adults')).toBeFocused();
});

test('a week or a day of the month before or after chooses its week and shows its month', async ({
  page,
}) => {
  await openNext(page, '/en/apartments/laerche');
  // In the list, the week that ends in the month, from the month before.
  const row = month(page).locator('.week.outside:not(.full)');
  for (let i = 0; i < 12 && !(await row.count()); i++) await toNext(page);
  const arrival = await row.locator('[role=gridcell]').getAttribute('data-date');
  const shown = await monthName(page).innerText();
  await row.locator('[role=gridcell]').click();
  await expect(monthName(page)).not.toHaveText(shown);
  await expect(chosen(page)).toHaveAttribute('data-date', arrival!);
  await expect(page).toHaveURL(new RegExp(`arrival=${arrival}`));
  // In the calendar, a free week's first day in the month after.
  await page.locator('app-booking-panel .views').getByTitle('Calendar').click();
  const day = month(page).locator('.day.outside:has(.start)');
  for (let i = 0; i < 12 && !(await day.count()); i++) await toNext(page);
  const start = await day.last().getAttribute('data-date');
  await day.last().click();
  await expect(chosen(page)).toHaveAttribute('data-date', start!);
  await expect(monthName(page)).toHaveText(
    new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(start!),
    ),
  );
  // A click on the chosen week chooses none.
  await chosen(page).click();
  await expect(chosen(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/arrival=/);
});

test('a change of language or a reload keeps the view and the month', async ({ page }) => {
  await openNext(page, '/de/wohnungen/laerche');
  // A week chosen, then the calendar and another month shown.
  await (await firstFree(page)).click();
  await page.locator('app-booking-panel .views').getByTitle('Kalender').click();
  await expect(page.locator('app-booking-panel .views')).toHaveAttribute('data-view', 'calendar');
  await expect(page).not.toHaveURL(/view=/);
  const before = await month(page).getAttribute('data-month');
  await next(page).click();
  await expect(month(page)).not.toHaveAttribute('data-month', before!);
  const shown = await month(page).getAttribute('data-month');
  // From the header's menu on a phone, else from its language control.
  const menu = page.locator('.header-narrow .icon-button');
  const control = (await menu.isVisible()) ? menu : page.locator('[data-language]');
  const box = (await control.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.getByRole('link', { name: 'English' }).click();
  await expect(page).toHaveURL(/\/en\/apartments\/laerche/);
  await expect(page.getByRole('radio', { name: 'Calendar' })).toBeChecked();
  await expect(month(page)).toHaveAttribute('data-month', shown!);
  await expect(panel(page).locator('[aria-selected=true]')).not.toHaveCount(0);
  // A reload shows the calendar from the server on, at the chosen week's month.
  const response = await page.reload();
  expect(await response!.text()).toContain('class="calendar"');
  await expect(page.getByRole('radio', { name: 'Calendar' })).toBeChecked();
});

test(
  'the calendar opens on the first month with a free week, unless the address names a week',
  { tag: '@any-engine' },
  async ({ page }) => {
    // Beds24 has every room taken for the first eight priced weeks from today and from the next
    // season's start; a season shown by date that ends within them is full.
    const site = 'http://localhost:4007';
    const free = (month: Locator) => month.locator('.week:not(.full, .outside)');
    for (const name of ['winter', 'summer']) {
      await open(page, `${site}/en/apartments/laerche?season=${name}`);
      const empty = season(page).locator('.panel-empty');
      if (await empty.count()) {
        await expect(empty).toHaveText(/is free any more\./);
        continue;
      }
      const months = season(page).locator('.month');
      const shown = Number(await month(page).getAttribute('data-month'));
      expect(shown).toBeGreaterThan(0);
      for (let i = 0; i < shown; i++) await expect(free(months.nth(i))).toHaveCount(0);
      await expect(free(month(page))).not.toHaveCount(0);
      const arrival = await months
        .first()
        .locator('.week.full:not(.outside) .week-cell')
        .first()
        .getAttribute('data-date');
      await open(page, `${site}/en/apartments/laerche?arrival=${arrival}`);
      await expect(month(page)).toHaveAttribute('data-month', '0');
    }
  },
);

test(
  'a shared link opens at its week’s season, whatever season the page would show',
  { tag: '@any-engine' },
  async ({ page, browser }) => {
    await open(page, '/de/wohnungen/laerche');
    const other = await page.locator('html').getAttribute('data-season');
    await panel(page).locator('.other-season').click();
    await expect(page.locator('html')).not.toHaveAttribute('data-season', other!);
    const shown = await page.locator('html').getAttribute('data-season');
    await (await firstFree(page)).click();
    // The week's arrival day gives the season. Away from it, the address names the shown one.
    await expect(page).toHaveURL(/arrival=/);
    await expect(page).not.toHaveURL(/season=/);
    await panel(page).locator('.other-season').click();
    await expect(page).toHaveURL(new RegExp(`season=${other}`));
    await panel(page).locator('.other-season').click();
    await expect(page).not.toHaveURL(/season=/);
    // Opened afresh, in this language and in the other.
    const english = await englishLink(page);
    for (const [link, book] of [
      [page.url(), 'Weiter zur Buchung'],
      [english!, 'Continue to booking'],
    ]) {
      const fresh = await browser.newPage();
      await open(fresh, link);
      await expect(fresh.locator('html')).toHaveAttribute('data-season', shown!);
      await expect(chosen(fresh)).toHaveCount(1);
      await expect(panel(fresh).getByRole('link', { name: book })).toBeVisible();
      await fresh.close();
    }
  },
);

test(
  'a full season, one not open yet and an unreachable Beds24 each say so',
  { tag: '@any-engine' },
  async ({ page }) => {
    // Where Beds24 has prices only up to today, the season shown by date is full and the next one
    // not open yet; neither has a total.
    await open(page, 'http://localhost:4003/en/apartments/laerche');
    await expect(panel(page).locator('.panel-empty:visible')).toHaveText(
      /No week of (Winter \d{4}\/\d\d|Summer \d{4}) is free any more\./,
    );
    await expect(panel(page).locator('.outcome:visible')).toHaveCount(0);
    await panel(page).locator('.other-season').click();
    await expect(season(page).locator('.panel-empty')).toContainText('are not open yet');
    const response = await open(page, 'http://localhost:4001/en/apartments/laerche');
    expect(response!.status()).toBe(503);
    await expect(panel(page)).toContainText('The free weeks cannot be shown just now.');
    await expect(panel(page).locator('button, a, input')).toHaveCount(0);
    // A linked week's arrival stays for a later visit; its departure, never read, leaves.
    await open(
      page,
      'http://localhost:4001/en/apartments/laerche?arrival=2027-01-02&departure=2027-01-03',
    );
    await expect(page).toHaveURL(/\/laerche\?arrival=2027-01-02$/);
  },
);

test('the panel’s season button slides the other season in and keeps the guests', async ({
  page,
}) => {
  await open(page, '/de/wohnungen/laerche');
  await pickCount(page, 'adults', 3);
  const button = panel(page).locator('.other-season');
  const before = await page.locator('html').getAttribute('data-season');
  const label = (await button.locator('span:visible').innerText()).trim();
  const moves = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .map((one) => (one.effect as KeyframeEffect).getKeyframes()[0]['translate'])
        .filter(Boolean),
    );
  await button.focus();
  await page.keyboard.press('Enter');
  await expect.poll(moves).toContainEqual(expect.stringMatching(/^[1-9][\d.]*px/));
  await expect(page.locator('html')).not.toHaveAttribute('data-season', before!);
  const after = await page.locator('html').getAttribute('data-season');
  await expect(panel(page).locator(`.panel-season[data-for=${after}]`)).toBeVisible();
  await expect(button.locator(`[data-for=${after}]`)).not.toHaveText(label);
  // The section is named by its heading and the season it shows.
  await expect(page.locator('#booking')).toHaveAccessibleName(`Woche wählen ${label}`);
  await expect(page.locator('#adults')).toHaveText('3');
  await expect(button).toBeFocused();
});

test('beside the content a panel taller than the window shows its foot', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await open(page, '/de/wohnungen/laerche');
  await page.evaluate(() => scrollTo({ top: 2000, behavior: 'instant' }));
  await expect
    .poll(() => panel(page).evaluate((box) => Math.round(box.getBoundingClientRect().bottom)))
    .toBeLessThanOrEqual(640);
  const left = await page.locator('.apartment-main').boundingBox();
  const right = await panel(page).boundingBox();
  expect(right!.x).toBeGreaterThan(left!.x + left!.width);
});

test('on a phone a bar leads to the panel while it is below the screen, with a week to its total', async ({
  page,
}) => {
  // Low enough that the page scrolls past the panel.
  await page.setViewportSize({ width: 375, height: 560 });
  await openNext(page, '/de/wohnungen/laerche');
  const bar = page.locator('.booking-bar');
  await expect(bar).toBeVisible();
  await expect(bar.locator('output:visible')).toHaveText(/ab €\s[\d.,]+ pro Woche/);
  await bar.getByRole('button', { name: 'Woche wählen' }).click();
  await expect(page.locator('#booking-title')).toBeFocused();
  await expect(bar).toBeHidden();
  await (await firstFree(page)).click();
  await page.evaluate(() => scrollTo(0, 0));
  await expect(bar).toBeVisible();
  // The week's price, without the tax the panel's total adds.
  const price = await chosen(page).innerText();
  await expect(bar.locator('.bar-parts > span:visible, output small:visible').nth(1)).toHaveText(
    price,
  );
  await bar.getByRole('button', { name: 'Weiter' }).click();
  const book = panel(page).getByRole('link', { name: 'Weiter zur Buchung' });
  await expect(book).toBeFocused();
  await expect(book).toHaveAttribute('href', /^\/de\/wohnungen\/laerche\/buchen\?arrival=/);
  await expect(bar).toBeHidden();
  // The panel's foot, its total and button, where the bar's foot was: 1rem above the screen's.
  await expect
    .poll(() => panel(page).evaluate((box) => innerHeight - box.getBoundingClientRect().bottom))
    .toBeCloseTo(16, 0);
  // Past the panel the footer's links stay uncovered.
  await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
  expect(await panel(page).evaluate((box) => box.getBoundingClientRect().bottom)).toBeLessThan(0);
  await expect(bar).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(bar).toBeHidden();
  // A season with no week to choose has no bar: the full one of a site with prices up to today.
  await page.setViewportSize({ width: 375, height: 560 });
  await open(page, 'http://localhost:4003/de/wohnungen/laerche');
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await expect(bar).toBeHidden();
});

test('a week in the address is shown at the first paint, before the application starts', async ({
  page,
  browser,
}) => {
  // A week of the next season, in an address without a season, opens in a browser that would show
  // today's season: by its date, and on the widest screen also by a remembered choice.
  await openNext(page, '/de/wohnungen/laerche');
  const today = await panel(page).locator('.panel-season').first().getAttribute('data-for');
  const later = await page.locator('html').getAttribute('data-season');
  await (await firstFree(page)).click();
  await expect(page).not.toHaveURL(/season=/);
  const stay = await chosen(page).locator('xpath=..').locator('[role=rowheader]').innerText();
  // On a tall tablet the panel's card is in view already, and the bar would cover it; a little
  // lower, only its heading is, and the bar shows.
  for (const [width, height, barShown] of [
    [375, 700, true],
    [820, 1150, true],
    [820, 1280, false],
    [1280, 700, false],
  ] as const) {
    const fresh = await browser.newPage({ viewport: { width, height } });
    if (width === 1280) await open(fresh, `/de?season=${today}`);
    await fresh.route(/\/main-[\w-]+\.js$/, () => undefined);
    await fresh.goto(page.url(), { waitUntil: 'commit' });
    await expect(fresh.locator('html')).toHaveAttribute('data-season', later!);
    const row = fresh.locator('.panel-season:visible .month[data-current] .week.chosen');
    await expect(row.locator('[role=rowheader]')).toHaveText(stay);
    await expect(row).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(fresh.locator('.outcome:visible .total')).toBeVisible();
    const bar = fresh.locator('.booking-bar');
    await expect(bar).toBeVisible({ visible: barShown });
    if (barShown) await expect(bar.getByRole('button', { name: 'Weiter' })).toBeVisible();
    await expect(fresh.locator('html')).not.toHaveAttribute('data-started');
    await fresh.close();
  }
});

// A bar's shown line by its parts, and where it sits: its distance from the screen's sides and
// foot, and whether its buttons stand to the right of its words.
const parts = (bar: Locator) =>
  bar.locator('.bar-parts > span:visible, output small:visible').allInnerTexts();
const place = (bar: Locator) =>
  bar.evaluate((box) => {
    const { left, right, bottom } = box.getBoundingClientRect();
    const line = [...box.children].find((one) => one.checkVisibility())!;
    const words = line.querySelector('output')!.getBoundingClientRect();
    const buttons = line.querySelector('.bar-actions')!.getBoundingClientRect();
    return {
      edges: [left, innerWidth - right, innerHeight - bottom].map(Math.round),
      right: buttons.left >= words.right && buttons.top < words.bottom,
    };
  });

for (const [path, book] of [
  ['/de/wohnungen/laerche', 'Weiter'],
  ['/en/apartments/laerche', 'Continue'],
] as const)
  test(`a chosen week comes back home in a bar alike (${path.slice(1, 3)})`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openNext(page, path);
    await (await firstFree(page)).click();
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    const phone = page.locator('.booking-bar');
    await expect(phone.locator('.bar-parts > span:visible, output small:visible')).toHaveText([
      /^Lärche$/,
      /€/,
      /./,
    ]);
    await expect(phone.getByRole('button', { name: book })).toBeVisible();
    const said = await parts(phone);
    const sits = await place(phone);
    expect(sits.right).toBe(true);
    // Home by the wordmark: the week is chosen in the list, and its bar reads and sits alike.
    await expect(page.locator('.wordmark a')).toHaveAttribute('href', /apartment=laerche&arrival=/);
    await page.locator('.wordmark a').click();
    await expect(page).toHaveURL(/apartment=laerche&arrival=\d{4}-\d\d-\d\d/);
    await expect(page.locator('.stay.chosen:visible')).toHaveCount(1);
    // And the apartment's link leads back to the week by its arrival alone.
    await expect(page.locator('.teaser h3 a', { hasText: 'Lärche' })).toHaveAttribute(
      'href',
      /\/laerche\?arrival=\d{4}-\d\d-\d\d$/,
    );
    const home = page.locator('.pick .booking-bar');
    await expect(home).toBeVisible();
    // At the list's top, where the bar keeps to the screen's foot.
    await page
      .locator('.weeks')
      .evaluate((list) => scrollTo({ top: list.offsetTop, behavior: 'instant' }));
    await expect(home.locator('.bar-parts > span:visible, output small:visible')).toHaveText(said);
    await expect.poll(() => place(home)).toEqual(sits);
    await expect(home.getByRole('link', { name: book })).toBeVisible();
    // On a desktop too the buttons stand to the right.
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect.poll(async () => (await place(home)).right).toBe(true);
  });

test('the site name leads home with the chosen week', async ({ page }) => {
  await openNext(page, '/en/apartments/laerche');
  await (await firstFree(page)).click();
  await expect(page).toHaveURL(/arrival=\d{4}-\d\d-\d\d/);
  const arrival = new URL(page.url()).searchParams.get('arrival');
  await expect(page.locator('.wordmark a')).toHaveAttribute(
    'href',
    `/en?apartment=laerche&arrival=${arrival}`,
  );
  await page.locator('.wordmark a').click();
  await expect(page).toHaveURL(`/en?apartment=laerche&arrival=${arrival}`);
  await expect(page.locator('.stay.chosen:visible')).toHaveCount(1);
});

test('a week from the address is chosen on the home page at the first paint', async ({
  page,
  browser,
}) => {
  // As on the apartment page: a week of the next season, by date and by a remembered choice.
  await openNext(page, '/de/wohnungen/laerche');
  const today = await panel(page).locator('.panel-season').first().getAttribute('data-for');
  const later = await page.locator('html').getAttribute('data-season');
  await (await firstFree(page)).click();
  await expect(page.locator('.wordmark a')).toHaveAttribute(
    'href',
    /\?apartment=laerche&arrival=[\d-]+$/,
  );
  const back = await page.locator('.wordmark a').getAttribute('href');
  for (const width of [375, 1280]) {
    const fresh = await browser.newPage({ viewport: { width, height: 700 } });
    if (width === 1280) await open(fresh, `/de?season=${today}`);
    await fresh.route(/\/main-[\w-]+\.js$/, () => undefined);
    await fresh.goto(back!, { waitUntil: 'commit' });
    await expect(fresh.locator('html')).toHaveAttribute('data-season', later!);
    await expect(fresh.locator('.stay.chosen:visible')).toHaveCount(1);
    await expect(fresh.locator('.pick .booking-bar')).toContainText('Lärche');
    await expect(fresh.locator('html')).not.toHaveAttribute('data-started');
    await fresh.close();
  }
});

test(
  'a header link carries the week to its home section; Back, its season and a switch stay',
  { tag: '@any-engine' },
  async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openNext(page, '/de/wohnungen/laerche');
    await (await firstFree(page)).click();
    await expect(page).toHaveURL(/arrival=\d{4}-\d\d-\d\d/);
    const arrival = new URL(page.url()).searchParams.get('arrival');
    const header = page.getByRole('navigation', { name: 'Hauptmenü' });
    await header.getByRole('link', { name: 'Freie Wochen' }).click();
    await expect(page).toHaveURL(
      new RegExp(`/de\\?apartment=laerche&arrival=${arrival}#freie-wochen$`),
    );
    const bar = page.locator('.pick .booking-bar');
    await expect(bar).toContainText('Lärche');
    const chosenWeek = await parts(bar);
    const html = page.locator('html');
    const shown = await html.getAttribute('data-season');
    // A section of the same page, another week there and the other season, which keeps the
    // fragment and names the season; then Back: the address's week and its season again.
    await header.getByRole('link', { name: 'Lage' }).click();
    await expect(page).toHaveURL(/#lage$/);
    await page.locator('[role=gridcell]:not([aria-selected=true]) .price:visible').last().click();
    await expect(page).not.toHaveURL(new RegExp(`arrival=${arrival}`));
    await page.locator('.other-season').first().click();
    await expect(html).not.toHaveAttribute('data-season', shown!);
    const other = await html.getAttribute('data-season');
    await expect(page).toHaveURL(new RegExp(`&season=${other}#lage$`));
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`arrival=${arrival}#freie-wochen$`));
    await expect(html).toHaveAttribute('data-season', shown!);
    await expect.poll(() => parts(bar)).toEqual(chosenWeek);
    // A season switched since stays: the link names it beside the week.
    await page.locator('.other-season').first().click();
    await expect(html).toHaveAttribute('data-season', other!);
    await expect(page).toHaveURL(new RegExp(`&season=${other}#freie-wochen$`));
    const link = header.getByRole('link', { name: 'Freie Wochen' });
    await expect(link).toHaveAttribute('href', new RegExp(`&season=${other}#freie-wochen$`));
    await link.click();
    await expect(page).toHaveURL(/#freie-wochen$/);
    await expect(html).not.toHaveAttribute('data-season', shown!);
  },
);

const plus = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 864e5).toISOString().slice(0, 10);
const barParts = (bar: Locator) => bar.locator('.bar-parts > span:visible, output small:visible');

for (const [lang, path, gone, book, taken] of [
  ['de', '/de/wohnungen/laerche', 'nicht mehr frei', 'Weiter zur Buchung', 'belegt'],
  ['en', '/en/apartments/laerche', 'no longer free', 'Continue to booking', 'booked'],
] as const)
  test(`a linked week booked since stays chosen as blocked on both pages (${lang})`, async ({
    page,
    browser,
  }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await openNext(page, path);
    const later = await page.locator('html').getAttribute('data-season');
    const booked = month(page).locator('.week.full .week-cell');
    for (let i = 0; i < 8 && !(await booked.count()); i++) await toNext(page);
    const arrival = (await booked.first().getAttribute('data-date'))!;
    const link = `${path}?arrival=${arrival}&departure=${plus(arrival, 7)}&season=${later}`;
    // At the first paint already, before the application starts.
    const fresh = await browser.newPage({ viewport: { width: 375, height: 700 } });
    await fresh.route(/\/main-[\w-]+\.js$/, () => undefined);
    await fresh.goto(link, { waitUntil: 'commit' });
    await expect(fresh.locator('.panel')).toHaveAttribute('data-blocked', '');
    await expect(fresh.locator('.booking-bar output:visible')).toContainText(gone);
    await fresh.close();
    // The panel: the week chosen in a disabled button's colours, its word in place of the price,
    // no total, and no booking.
    await open(page, link);
    await expect(panel(page)).toHaveAttribute('data-blocked', '');
    const row = month(page).locator('.week.chosen');
    await expect(row.locator('.week-cell')).toHaveText(taken);
    await expect(row.locator('.week-cell')).toHaveAttribute('aria-selected', 'true');
    const outcome = page.locator('.outcome:visible');
    await expect(outcome.locator('.total dd')).toHaveText([taken]);
    await expect(outcome.getByRole('button', { name: book })).toBeDisabled();
    // The phone bar: the reason in place of the price, and only the cross.
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    const bar = page.locator('.booking-bar');
    await expect(barParts(bar)).toHaveText(['Lärche', gone, /\d/]);
    await expect(bar.locator('.button:visible')).toHaveCount(0);
    await expect(bar.locator('.bar-clear:visible')).toHaveCount(1);
    await expect(page).toHaveURL(new RegExp(`arrival=${arrival}`));
    const scan = await new AxeBuilder({ page }).include('.booking').analyze();
    expect(scan.violations).toEqual([]);
    // Home by the wordmark: the same week, chosen and blocked in the list and its bar.
    await page.locator('.wordmark a').click();
    await expect(page).toHaveURL(new RegExp(`apartment=laerche&arrival=${arrival}`));
    await expect(page.locator('.weeks [aria-selected=true]:visible')).toHaveText(taken);
    const pick = page.locator('.pick .booking-bar');
    await expect(barParts(pick)).toHaveText(['Lärche', gone, /\d/]);
    await expect(pick.locator('.button:visible')).toHaveCount(0);
    const home = await new AxeBuilder({ page }).include('.weeks').analyze();
    expect(home.violations).toEqual([]);
  });

// The demo's season that a day lies in began on the latest of the seasons' starts before it,
// and its weeks start on Saturdays.
const starts: string[] = Object.values(
  JSON.parse(readFileSync('content/demo/site.json', 'utf8')).seasons as Record<
    string,
    { start: string }
  >,
).map(({ start }) => start);
const seasonStart = (day: string) => {
  const year = Number(day.slice(0, 4));
  return [year - 1, year]
    .flatMap((one) => starts.map((start) => `${one}-${start}`))
    .filter((start) => start <= day)
    .sort()
    .at(-1)!;
};
const saturdayFrom = (day: string) => plus(day, (6 - new Date(day).getUTCDay() + 7) % 7);

test('a linked week that has passed stays blocked, also in a full season', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  const today = new Date().toISOString().slice(0, 10);
  const passed = saturdayFrom(seasonStart(today));
  test.skip(passed >= today, 'the shown season has no Saturday before today yet');
  // A site with prices up to today: its shown season is full, and its passed week has no row.
  const site = 'http://localhost:4003';
  await open(page, `${site}/de/wohnungen/laerche?arrival=${passed}&departure=${plus(passed, 7)}`);
  await expect(panel(page)).toHaveAttribute('data-blocked', '');
  const outcome = page.locator('.outcome:visible');
  await expect(outcome.locator('.total dd')).toHaveText(['belegt']);
  await expect(outcome.getByRole('button', { name: 'Weiter zur Buchung' })).toBeDisabled();
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  const bar = page.locator('.booking-bar');
  await expect(barParts(bar)).toHaveText(['Lärche', 'nicht mehr frei', /\d/]);
  // The cross by keyboard: the bar leaves no button for the full season, so the focus goes to
  // the panel's heading.
  await bar.locator('.bar-clear:visible').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#booking-title')).toBeFocused();
  await expect(page).not.toHaveURL(/arrival=/);
  // The home page: no row to choose, the bar says why, and its cross leads to the heading.
  await open(page, `${site}/de?apartment=laerche&arrival=${passed}`);
  await expect(page.locator('.weeks [aria-selected=true]')).toHaveCount(0);
  const pick = page.locator('.pick');
  await expect(barParts(pick)).toHaveText(['Lärche', 'nicht mehr frei', /\d/]);
  await pick.locator('.bar-clear').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.weeks h2')).toBeFocused();
  await expect(page).not.toHaveURL(/arrival=/);
  // On a desktop, with no bar, the panel's own button clears it.
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, `${site}/de/wohnungen/laerche?arrival=${passed}`);
  await outcome.getByRole('button', { name: 'Gewählte Woche aufheben' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#booking-title')).toBeFocused();
  await expect(panel(page)).not.toHaveAttribute('data-blocked');
  await expect(page).not.toHaveURL(/arrival=/);
});

test('a linked week from last year or of no date is dropped', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  const today = new Date().toISOString().slice(0, 10);
  const last = plus(today, -365);
  for (const arrival of [last, '2027-02-00']) {
    await open(page, `/de/wohnungen/laerche?arrival=${arrival}&departure=${plus(last, 7)}`);
    await expect(page).not.toHaveURL(/arrival=/);
    await expect(panel(page)).not.toHaveAttribute('data-blocked');
    await expect(page.locator('.bar-clear:visible')).toHaveCount(0);
    await open(page, `/de?apartment=laerche&arrival=${arrival}`);
    await expect(page).not.toHaveURL(/arrival=/);
    await expect(page.locator('.pick')).toHaveCount(0);
  }
});

test('the phone bar’s cross clears the week and leaves the focus on its button', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await openNext(page, '/de/wohnungen/laerche');
  await (await firstFree(page)).click();
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  const bar = page.locator('.booking-bar');
  await bar.getByRole('button', { name: 'Gewählte Woche aufheben' }).click();
  await expect(bar.getByRole('button', { name: 'Woche wählen' })).toBeFocused();
  await expect(page).not.toHaveURL(/arrival=/);
  await expect(panel(page).locator('[aria-selected=true]')).toHaveCount(0);
});

test(
  'the calendar, once chosen, stays on every apartment page, also in a new browser, until the list is chosen',
  { tag: '@any-engine' },
  async ({ page, browser }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, '/en/apartments/laerche');
    await page.locator('app-booking-panel .views').getByTitle('Calendar').click();
    await expect(page.locator('app-booking-panel .views')).toHaveAttribute('data-view', 'calendar');
    const [cookie] = (await page.context().cookies()).filter(({ name }) => name === 'view');
    expect(cookie.value).toBe('calendar');
    expect((cookie.expires * 1000 - Date.now()) / 864e5).toBeCloseTo(30, 0);
    // By a link that carries only the guests, then an apartment's from the header.
    await page.getByRole('contentinfo').getByRole('link', { name: 'Imprint' }).click();
    await expect(page).toHaveURL(/\/en\/imprint$/);
    await openMenu(page, 'Apartments');
    const [response] = await Promise.all([
      page.waitForResponse(/\/en\/apartments\/ahorn$/),
      page
        .getByRole('navigation', { name: 'Apartments' })
        .getByRole('link', { name: 'Ahorn' })
        .click(),
    ]);
    expect(await response.text()).toContain('class="calendar"');
    // Only a page that renders the view varies by the cookie.
    expect(response.headers()['vary']).toMatch(/cookie/i);
    expect((await page.request.get('/en/faq')).headers()['vary'] ?? '').not.toMatch(/cookie/i);
    await expect(page.getByRole('radio', { name: 'Calendar' })).toBeChecked();
    // Also by way of the home page.
    await page.locator('.wordmark a').click();
    await expect(page).toHaveURL(/\/en$/);
    await page.locator('.teaser h3 a', { hasText: 'Zirbe' }).click();
    await expect(page).toHaveURL(/\/en\/apartments\/zirbe$/);
    await expect(page.getByRole('radio', { name: 'Calendar' })).toBeChecked();
    // A new browser with the cookie shows the calendar at its first paint, before the
    // application starts.
    const later = await browser.newContext({ storageState: await page.context().storageState() });
    const fresh = await later.newPage();
    await fresh.route(/\/main-[\w-]+\.js$/, () => undefined);
    await fresh.goto('/en/apartments/laerche', { waitUntil: 'commit' });
    await expect(
      fresh.locator('.panel-season:visible .month[data-current] .calendar'),
    ).toBeVisible();
    await expect(fresh.locator('.month-weeks')).toHaveCount(0);
    await expect(fresh.locator('html')).not.toHaveAttribute('data-started');
    await later.close();
    // The list is the default again, and nothing is kept for it.
    await page.locator('app-booking-panel .views').getByTitle('List').click();
    await expect(page.locator('app-booking-panel .views')).toHaveAttribute('data-view', 'list');
    expect((await page.context().cookies()).filter(({ name }) => name === 'view')).toEqual([]);
    await page.reload();
    await expect(page.getByRole('radio', { name: 'List' })).toBeChecked();
  },
);

test('a page restored from the browser’s cache takes the view chosen since', async ({ page }) => {
  await open(page, '/en/apartments/laerche');
  await page.context().addCookies([{ name: 'view', value: 'calendar', url: page.url() }]);
  // Playwright's browsers keep no page in that cache, so the test sends what a return sends.
  await page.evaluate(() =>
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  await expect(page.locator('app-booking-panel .views')).toHaveAttribute('data-view', 'calendar');
});

// One test per width: six scans in one come too close to the test's time limit.
for (const width of [320, 1280])
  test(
    `the panel passes axe at ${width} px, in both views and with a list open`,
    { tag: '@any-engine' },
    async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openNext(page, '/en/apartments/laerche');
      await (await firstFree(page)).click();
      const scan = async (place: 'list' | 'calendar') => {
        // The fade starts after the view's render, so a check before it would find none.
        await page.waitForFunction(
          (view) =>
            document.querySelector(`app-booking-panel .views[data-view="${view}"]`) &&
            !document.getAnimations().length,
          place,
        );
        const { violations } = await new AxeBuilder({ page }).include('.booking').analyze();
        expect(violations, place).toEqual([]);
      };
      await scan('list');
      expect(
        await month(page)
          .locator('.week')
          .evaluateAll((rows) => rows.every((row) => row.scrollWidth <= row.clientWidth)),
        'rows fit',
      ).toBe(true);
      await page.locator('app-booking-panel .views').getByTitle('Calendar').click();
      await scan('calendar');
      await page.locator('#adults').click();
      const { violations } = await new AxeBuilder({ page })
        .include('.booking')
        .include('.spartan-select-content')
        .analyze();
      expect(violations, 'open list').toEqual([]);
    },
  );

test('an apartment too small says why and does not book', async ({ page }) => {
  await openNext(page, '/de/wohnungen/laerche?adults=4&child=5');
  await expect(page.locator('.small-note')).toHaveText('Zu klein für 5 Gäste');
  const week = await firstFree(page);
  await week.click();
  const outcome = panel(page).locator('.outcome:visible');
  await expect(outcome.getByRole('button', { name: 'Weiter zur Buchung' })).toBeDisabled();
  // The group changes, not the week: nothing offers to clear it.
  await expect(outcome.getByRole('button', { name: 'Gewählte Woche aufheben' })).toHaveCount(0);
  // The chosen week, blocked, stays chosen after a click and after Enter on it.
  await week.click();
  await expect(week).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(week).toHaveAttribute('aria-selected', 'true');
  await pickCount(page, 'children', 0);
  await expect(page.locator('.small-note')).toBeEmpty();
  await expect(outcome.getByRole('link', { name: 'Weiter zur Buchung' })).toHaveAttribute(
    'href',
    /\/de\/wohnungen\/laerche\/buchen\?arrival=[\d-]+&adults=4$/,
  );
});

test('going on needs every child’s age, which the panel asks for at its select', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  // Six adults and a child without an age may fit Ahorn, which takes a baby beside six.
  await openNext(page, '/de/wohnungen/ahorn?adults=6&child=');
  await expect(page.locator('.small-note')).toBeEmpty();
  // Before a week is chosen the phone bar's button leads to the weeks, not to the ages.
  await page.locator('.booking-bar').getByRole('button', { name: 'Woche wählen' }).click();
  await expect(page.locator('#booking-title')).toBeFocused();
  await (await firstFree(page)).click();
  // Until every age is chosen the way on is a button, with no address to open elsewhere.
  const outcome = panel(page).locator('.outcome:visible');
  await expect(outcome.getByRole('link')).toHaveCount(0);
  const here = page.url();
  await outcome.getByRole('button', { name: 'Weiter zur Buchung' }).click();
  await expect(page).toHaveURL(here);
  const unset = page.locator('#child-1');
  await expect(unset).toBeFocused();
  await expect(unset).toHaveAccessibleDescription('Bitte wählen Sie das Alter jedes Kindes.');
  await expect(unset).toHaveAttribute('aria-invalid', 'true');
  // Beside five adults and a baby, the unset age fits either way; only it is described by the
  // error.
  const url = new URL(here);
  await open(page, url.pathname + url.search.replace('adults=6&child=', 'adults=5&child=1&child='));
  await outcome.getByRole('button', { name: 'Weiter zur Buchung' }).click();
  await expect(page.locator('#child-2')).toBeFocused();
  for (const id of ['adults', 'children', 'child-1'])
    await expect(page.locator(`#${id}`)).not.toHaveAccessibleDescription(/./);
  await expect(page.locator('#child-1')).not.toHaveAttribute('aria-invalid', 'true');
  expect((await new AxeBuilder({ page }).include('.booking').analyze()).violations).toEqual([]);
  // Once a week is chosen, the phone bar's button asks the same.
  await page.evaluate(() => scrollTo(0, 0));
  await page.locator('.booking-bar').getByRole('button', { name: 'Weiter' }).click();
  await expect(page.locator('#child-2')).toBeFocused();
  await pickAge(page, 2, '0 Jahre');
  await expect(page.locator('.ages-missing')).toHaveCount(0);
  await expect(page.locator('#child-2')).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('.small-note')).not.toBeEmpty();
  // Two babies are one more than Ahorn takes; a child of 9 counts and fits beside 5 adults.
  await pickAge(page, 2, '9 Jahre');
  await outcome.getByRole('link', { name: 'Weiter zur Buchung' }).click();
  await expect(page).toHaveURL(
    /\/de\/wohnungen\/ahorn\/buchen\?arrival=.+&adults=5&child=1&child=9$/,
  );
});

test('a baby counts towards the guests only where the apartment says so, and never towards the tax', async ({
  page,
}) => {
  // Lärche counts a baby among its four guests.
  await openNext(page, '/de/wohnungen/laerche?adults=4&child=1');
  await expect(page.locator('.small-note')).toHaveText('Zu klein für 5 Gäste');
  await pickCount(page, 'adults', 3);
  await expect(page.locator('.small-note')).toBeEmpty();
  await (await firstFree(page)).click();
  await expect(panel(page).locator('.outcome:visible .total div').nth(1)).toContainText(
    'Ortstaxe 3 Erwachsene × 7 Nächte',
  );
  // Ahorn takes one beside its six; a second baby is one more than it takes, and Zirbe takes none.
  await openNext(page, '/de/wohnungen/ahorn?adults=6&child=1');
  await expect(page.locator('.small-note')).toBeEmpty();
  await pickCount(page, 'adults', 5);
  await pickCount(page, 'children', 2);
  await pickAge(page, 2, '0 Jahre');
  await expect(page.locator('.small-note')).toHaveText('Platz nur für ein Baby');
  await open(page, '/de/wohnungen/zirbe?child=0');
  await expect(page.locator('.small-note')).toHaveText('Kein Platz für ein Baby');
});
