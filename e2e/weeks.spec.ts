import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { toLanguage } from './header';
import { phoneWidth } from './phone';

// The server dates the seasons by today, so these tests take the seasons from the page. The
// simulator prices every season ahead of today, so the next season always has free weeks.
const panel = (page: Page) => page.locator('.weeks-body:visible');
const button = (page: Page) => page.locator('.other-season');
const season = (page: Page) => page.locator('html').getAttribute('data-season');
const settled = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
// On a phone the shown apartment's header, and its button to the one before (-1) or after (1).
const header = (page: Page) => page.locator('.weeks-columns > :not(:first-child, .elsewhere)');
const turn = (page: Page, step: -1 | 1) => header(page).locator(`[data-step="${step}"]`);

// The season's rows of the first two weeks shown, which leave out the weeks booked in every
// apartment before them.
const rowsShown = (page: Page) =>
  panel(page)
    .locator('.weeks-row [data-pick^="0-"]')
    .evaluateAll((cells) =>
      cells.slice(0, 2).map((cell) => cell.getAttribute('data-pick')!.slice(2)),
    );

// The list's button, once the application has started.
async function toOtherSeason(page: Page) {
  const before = await season(page);
  await expect(page.locator('html')).toHaveAttribute('data-started', '');
  await button(page).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-season', before!);
  await settled(page);
}

test('the next season lists its weeks with a price or "booked" per apartment', async ({ page }) => {
  // Every apartment's column, as from 48rem up.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en');
  await expect(button(page)).toHaveAccessibleName(
    /^Next season: (Winter \d{4}\/\d\d|Summer \d{4})$/,
  );
  await toOtherSeason(page);
  const grid = page.getByRole('grid', { name: 'Free weeks' });
  for (const name of ['Zirbe', 'Lärche', 'Ahorn'])
    await expect(grid.getByRole('columnheader', { name })).toContainText(
      /Up to \d guests · \d+\sm²/,
    );
  await expect(grid.getByRole('columnheader', { name: 'Zirbe' })).toHaveAccessibleName(
    /^Zirbe · Up to \d guests · \d+ square metres$/,
  );
  const dates = await panel(page).getByRole('rowheader').first().innerText();
  // Older locale data puts a comma after the weekday, as WebKit on Ubuntu 24.04 does.
  expect(dates.replace(/\s+/g, ' ').trim()).toMatch(/^Sat,? \d\d\/\d\d – Sat,? \d\d\/\d\d$/);
  // The headers say the week and the apartment, so a cell says only its own price or "booked".
  await expect(panel(page).getByRole('rowheader').first()).toHaveAccessibleName(
    /^Saturday,?\s\d+\s\w+\s–\sSaturday,?\s\d+\s\w+$/,
  );
  await expect(panel(page).locator('.stay').first()).toHaveAccessibleName(/^€[\d,.]+$/);
  await expect(panel(page).locator('.booked').first()).toHaveAccessibleName('booked');
  await expect(panel(page).getByText('booked').first()).toBeVisible();
  await expect(page.locator('.weeks-note')).toHaveText(
    'Price per week including the final cleaning. Plus a local tax of €3.50 per adult and night.',
  );
});

// The demo names main weeks in both seasons, with weeks before and after them.
test('a season opens on its main weeks, and its buttons show the weeks around them', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en');
  await toOtherSeason(page);
  const more = panel(page).locator('.weeks-more button');
  await expect(more).toHaveCount(2);
  await expect(more.first()).toHaveAccessibleName(/^Show weeks in \w+( and \w+)?$/);
  await expect(more.last()).toHaveAccessibleName(/^Show weeks in \w+$/);
  const rows = () => panel(page).getByRole('rowheader').count();
  const shown = await rows();
  // The later weeks by mouse, then the earlier ones from further up: the page stays where it is
  // and the focus goes to the first week shown.
  await more.last().click();
  await expect(more).toHaveCount(1);
  await more.evaluate((button) => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const top = await page.evaluate(() => scrollY);
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(more).toHaveCount(0);
  expect(await rows()).toBeGreaterThan(shown);
  await expect(panel(page).locator('.weeks-row').first().locator(':focus')).toHaveCount(1);
  expect(Math.abs((await page.evaluate(() => scrollY)) - top)).toBeLessThan(100);
  // A week chosen outside the main weeks keeps its side open. With it chosen, the other button
  // still sends the focus to the first week it shows.
  await panel(page).locator('.stay .price').first().click();
  await expect(page).toHaveURL(/arrival=/);
  await page.reload();
  await expect(panel(page).locator('.chosen')).toBeVisible();
  await expect(more).toHaveCount(1);
  const before = await rows();
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(more).toHaveCount(0);
  await expect(
    panel(page).locator('.weeks-row:not(.weeks-more)').nth(before).locator('[data-pick^="0-"]'),
  ).toBeFocused();
  // The chosen week's season stays shown.
  await page.goto('/de');
  await expect(more.first()).toHaveAccessibleName(/^Wochen im .+ zeigen$/);
});

test('only the price chooses its week, and only the price reacts to the mouse', async ({
  page,
  isMobile,
}) => {
  // The columns share the card's width here, so the cell is wider than its price.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en');
  await toOtherSeason(page);
  const stay = panel(page).locator('.stay').first();
  const price = stay.locator('.price');
  const unlit = 'rgba(0, 0, 0, 0)';
  await stay.scrollIntoViewIfNeeded();
  const cell = (await stay.boundingBox())!;
  const beside = { x: cell.x + 4, y: cell.y + cell.height / 2 };
  await expect(stay).toHaveCSS('cursor', 'auto');
  await expect(price).toHaveCSS('cursor', 'pointer');
  await expect(panel(page).locator('.booked').first()).toHaveCSS('cursor', 'auto');
  // Lit first, so that unlit beside it is not the start of the pill's transition. A touch screen
  // has no hover to light it.
  if (!isMobile) {
    await price.hover();
    await expect(price).not.toHaveCSS('background-color', unlit);
    await page.mouse.move(beside.x, beside.y);
    await expect(price).toHaveCSS('background-color', unlit);
  }
  await page.mouse.click(beside.x, beside.y);
  await expect(stay).toHaveAttribute('aria-selected', 'false');
  await expect(page.locator('.pick')).toHaveCount(0);
  await price.click();
  await expect(stay).toHaveAttribute('aria-selected', 'true');
});

test('a click without a pointer chooses a free cell from anywhere, and never a booked one', async ({
  page,
}) => {
  // Every apartment's column: on a phone the one shown may be booked out all season.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en');
  await toOtherSeason(page);
  const stay = panel(page).locator('.stay:visible').first();
  await stay.dispatchEvent('click');
  await expect(stay).toHaveAttribute('aria-selected', 'true');
  const booked = panel(page).locator('.booked:visible').first();
  // A booked cell's click would clear the chosen week.
  await booked.dispatchEvent('click');
  await expect(stay).toHaveAttribute('aria-selected', 'true');
});

test('a chosen week leads to its apartment with the stay, also in a fresh browser', async ({
  page,
  browser,
}) => {
  await page.goto('/de');
  await toOtherSeason(page);
  const first = panel(page).locator('.stay:visible').first();
  const column = await first.getAttribute('aria-colindex');
  const apartment = await page
    .locator(`[role=columnheader][aria-colindex="${column}"] .weeks-name`)
    .innerText();
  const dates = await first.locator('..').getByRole('rowheader').innerText();
  const price = await first.innerText();
  await first.locator('.price').click();
  await expect(first).toHaveAttribute('aria-selected', 'true');
  // The week's price as the list shows it: the tax is added on the apartment's page.
  const amount = Number(price.replace(/[^\d,]/g, '').replace(',', '.'));
  const money = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' });
  const shown = money.format(amount).replace(',00', '');
  await expect(page.locator('.pick .bar-parts > span, .pick output small')).toHaveText([
    apartment,
    shown,
    dates.replace(/\s+/g, ' ').trim(),
  ]);
  const season = await page.locator('html').getAttribute('data-season');
  const next = page.locator('.pick').getByRole('link', { name: 'Weiter' });
  await expect(next).toHaveAttribute(
    'href',
    /^\/de\/wohnungen\/(zirbe|laerche|ahorn)\?arrival=\d{4}-\d\d-\d\d$/,
  );
  await next.click();
  await expect(page).toHaveURL(/\/de\/wohnungen\/(zirbe|laerche|ahorn)\?arrival=\d{4}-\d\d-\d\d$/);
  // Sent on: whoever opens it sees the week's season and the week chosen.
  const fresh = await browser.newPage();
  await fresh.goto(page.url());
  await expect(fresh.locator('html')).toHaveAttribute('data-season', season!);
  await expect(
    fresh.locator('.panel-season:visible .month[data-current] [aria-selected=true]'),
  ).toHaveCount(1);
  await fresh.close();
});

test('a chosen week is cleared by a second click, Enter, Space or the bar, and waits for its season', async ({
  page,
}) => {
  await page.goto('/en');
  await toOtherSeason(page);
  const stay = panel(page).locator('.stay:visible').first();
  const selected = () => expect(stay).toHaveAttribute('aria-selected', 'true');
  const unselected = () => expect(stay).toHaveAttribute('aria-selected', 'false');
  await stay.locator('.price').click();
  await expect(page.locator('.pick')).toBeVisible();
  await stay.locator('.price').click();
  await unselected();
  await expect(page.locator('.pick')).toHaveCount(0);
  await stay.focus();
  for (const key of ['Enter', ' ']) {
    await page.keyboard.press(key);
    await selected();
    await page.keyboard.press(key);
    await unselected();
  }

  await stay.locator('.price').click();
  const chosen = await page.locator('.pick output').textContent();
  // The bar belongs to its season: hidden while the other one is shown, back with its own.
  await button(page).click();
  await settled(page);
  await expect(page.locator('.pick')).toBeHidden();
  await button(page).click();
  await settled(page);
  await expect(page.locator('.pick output')).toHaveText(chosen!);
  await page.getByRole('button', { name: 'Clear the chosen week' }).click();
  await expect(page.locator('.pick')).toHaveCount(0);
  await unselected();
  await expect(stay).toBeFocused();
});

// The cross returns the focus to the price. A pointer has no use for the price's place, so the
// page stays; a keyboard follows the focus. Pressed by coordinates: a locator's click would
// scroll the cross into view itself.
test('the bar’s cross keeps the page in place for a pointer and shows the price for a keyboard', async ({
  page,
}, { project }) => {
  // Where the page rests once a smooth scroll, if any, has ended.
  const rest = () =>
    page.evaluate(
      () =>
        new Promise<number>((done) => {
          addEventListener('scrollend', () => done(scrollY), { once: true });
          setTimeout(() => done(scrollY), 1000);
        }),
    );
  await page.goto('/en');
  await toOtherSeason(page);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 800 });
    const press = project.use.hasTouch
      ? (x: number, y: number) => page.touchscreen.tap(x, y)
      : (x: number, y: number) => page.mouse.click(x, y);
    for (const by of [press, null]) {
      const stays = panel(page).locator('.stay:visible');
      const stay = stays.nth(Math.floor((await stays.count()) / 2));
      await stay.locator('.price').click();
      await expect(page.locator('.pick')).toBeVisible();
      // The price 100 px below the window.
      await stay.evaluate((cell) =>
        scrollBy({
          top: cell.getBoundingClientRect().top - innerHeight - 100,
          behavior: 'instant',
        }),
      );
      await expect(stay).not.toBeInViewport();
      const before = await page.evaluate(() => scrollY);
      const cross = page.getByRole('button', { name: 'Clear the chosen week' });
      if (by) {
        const box = (await cross.boundingBox())!;
        await by(box.x + box.width / 2, box.y + box.height / 2);
      } else {
        await cross.focus();
        await page.keyboard.press('Enter');
      }
      await expect(page.locator('.pick')).toHaveCount(0);
      await expect(stay).toBeFocused();
      if (by) expect(await rest(), `${width}`).toBe(before);
      else await expect(stay).toBeInViewport();
    }
  }
});

// The grid pattern of the WAI-ARIA Authoring Practices: one tab stop, arrows that move without
// choosing, Home and End in a row, Page Up and Page Down by a month.
test('the list is one tab stop that the keys move through as a grid', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en');
  await toOtherSeason(page);
  const cells = panel(page).locator('[data-pick]');
  const at = () => page.evaluate(() => document.activeElement?.getAttribute('data-pick'));
  const press = async (key: string, pick: string) => {
    await page.keyboard.press(key);
    await expect.poll(at, key).toBe(pick);
  };
  await expect(page.locator('.weeks-grid [tabindex="0"]')).toHaveCount(1);
  const [first, second] = await rowsShown(page);

  // From the last control before it, the button to the weeks before the main weeks.
  await panel(page).locator('.weeks-more button').first().focus();
  await page.keyboard.press('Tab');
  await expect.poll(at).toBe(`0-${first}`);
  await press('ArrowRight', `1-${first}`);
  await press('ArrowDown', `1-${second}`);
  await press('End', `2-${second}`);
  await press('Home', `0-${second}`);
  await press('ArrowUp', `0-${first}`);
  await expect(panel(page).locator('[aria-selected=true]')).toHaveCount(0);

  // Page Down goes to the next month's week at the same place in it.
  const months = await panel(page)
    .locator('.weeks-month')
    .evaluateAll((groups) =>
      groups.map((group) =>
        [...group.querySelectorAll('[data-pick^="0-"]')].map(
          (cell) => (cell as HTMLElement).dataset['pick'],
        ),
      ),
    );
  await press('PageDown', months[1][0]!);
  await press('PageUp', months[0][0]!);
  await press('Control+End', (await cells.last().getAttribute('data-pick'))!);
  await press('Control+Home', `0-${first}`);

  // A booked week can be reached, but Enter on it leaves the chosen week alone.
  const free = panel(page).locator('.stay').first();
  const booked = panel(page).locator('.booked').first();
  await free.focus();
  await page.keyboard.press('Enter');
  await expect(free).toHaveAttribute('aria-selected', 'true');
  await booked.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press(' ');
  await expect(free).toHaveAttribute('aria-selected', 'true');

  // Tab leaves the list for the button to the weeks after the main weeks, then the bar;
  // Shift+Tab, and Tab after a change of season and back, enter at the chosen week.
  await page.keyboard.press('Tab');
  await expect(panel(page).locator('.weeks-more button').last()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Clear the chosen week' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(free).toBeFocused();
  await toOtherSeason(page);
  await toOtherSeason(page);
  await panel(page).locator('.weeks-more button').first().focus();
  await page.keyboard.press('Tab');
  await expect(free).toBeFocused();
  await expect(page.locator('.weeks-grid [tabindex="0"]')).toHaveCount(1);
});

// A busy phone can take the next key before the grid has rendered the last one. Angular renders
// from a timeout or an animation frame, so without them it does not render at all.
test('Tab right after Page Up leaves the list, also before the grid renders', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en');
  // The next season has two months of weeks also when the current one is in its last.
  await toOtherSeason(page);
  const months = panel(page).locator('.weeks-month');
  const later = months.nth(1).locator('[data-pick]').first();
  await later.focus();
  await expect(later).toHaveAttribute('tabindex', '0');
  await page.evaluate(() => {
    window.setTimeout = (() => 0) as never;
    window.requestAnimationFrame = () => 0;
  });
  await page.keyboard.press('PageUp');
  await expect(months.first().locator('[data-pick]').first()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('.weeks-grid [data-pick]:focus')).toHaveCount(0);
});

test('a week chosen in a wide window stays shown when it narrows', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en');
  await toOtherSeason(page);
  const week = panel(page).locator('.stay[data-pick^="1-"]').first();
  await week.focus();
  await page.keyboard.press('Enter');
  await expect(week).toHaveAttribute('aria-selected', 'true');
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(header(page)).toContainText('Lärche');
  await expect(week).toBeVisible();
  await page.getByRole('button', { name: 'Clear the chosen week' }).click();
  await expect(week).toBeFocused();
  await expect(week).toHaveAttribute('aria-selected', 'false');
});

test('four apartments with long names fit the header on a phone and the card on a desktop', async ({
  page,
}) => {
  for (const path of ['/it', '/nl']) {
    await page.goto(`http://localhost:4002${path}`);
    await expect(page.locator('html')).toHaveAttribute('data-started', '');
    // On a phone the shown name stands between its buttons, inside the card.
    for (const width of [320, 375, 600]) {
      await page.setViewportSize({ width, height: 800 });
      const place = `${path} at ${width}`;
      for (let i = 0; i < 4; i++) {
        const [before, name, after] = await Promise.all(
          ['[data-step="-1"]', '.weeks-name', '[data-step="1"]'].map((part) =>
            header(page).locator(part).boundingBox(),
          ),
        );
        expect(before!.x + before!.width, place).toBeLessThanOrEqual(name!.x);
        expect(name!.x + name!.width, place).toBeLessThanOrEqual(after!.x);
        await turn(page, 1).click();
      }
      expect(
        await page.locator('html').evaluate((html) => html.scrollWidth - html.offsetWidth),
        place,
      ).toBe(0);
    }
    // From 48rem every apartment has its column, all of it in the card, and the names wrap
    // with room between them.
    for (const width of [768, 895, 896, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const place = `${path} at ${width}`;
      expect(
        await page.locator('html').evaluate((html) => html.scrollWidth - html.offsetWidth),
        place,
      ).toBe(0);
      await expect(page.locator('.turn:visible')).toHaveCount(0);
      const sheet = page.locator('.sheet').first();
      expect(await sheet.evaluate((card) => card.scrollWidth - card.clientWidth), place).toBe(0);
      const names = await page.locator('.weeks-name').evaluateAll((spans) =>
        spans.map((span) => {
          const text = document.createRange();
          text.selectNodeContents(span);
          return text.getBoundingClientRect();
        }),
      );
      for (let i = 1; i < names.length; i++)
        expect(names[i].left - names[i - 1].right, place).toBeGreaterThanOrEqual(16);
    }
  }
});

test('on a phone the header’s buttons name the apartments beside and go round them', async ({
  page,
}) => {
  await phoneWidth(page, 320, 800);
  await page.goto('/en');
  await expect(page.locator('html')).toHaveAttribute('data-started', '');
  await expect(header(page).locator('.weeks-name')).toHaveText('Zirbe');
  await expect(turn(page, -1)).toHaveAccessibleName('Apartment Ahorn');
  await expect(turn(page, 1)).toHaveAccessibleName('Apartment Lärche');
  for (const name of ['Lärche', 'Ahorn', 'Zirbe']) {
    await turn(page, 1).click();
    await expect(header(page).locator('.weeks-name')).toHaveText(name);
  }
  await turn(page, -1).click();
  await expect(header(page).locator('.weeks-name')).toHaveText('Ahorn');
  // Without the application every apartment is listed, and no button shows.
  const page2 = await page.context().browser()!.newPage({ javaScriptEnabled: false });
  await phoneWidth(page2, 320, 800);
  await page2.goto(page.url());
  await expect(page2.locator('.weeks-name:visible')).toHaveCount(3);
  await expect(page2.locator('.turn:visible')).toHaveCount(0);
  await page2.close();
});

test('on a phone the arrows stay in the shown apartment', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/en');
  await toOtherSeason(page);
  const at = () => page.evaluate(() => document.activeElement?.getAttribute('data-pick'));
  const [first, second] = await rowsShown(page);
  await panel(page).locator(`[data-pick="0-${first}"]`).focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(at).toBe(`0-${first}`);
  await page.keyboard.press('ArrowDown');
  await expect.poll(at).toBe(`0-${second}`);
  await turn(page, -1).click();
  await expect(page.locator('.weeks-grid [tabindex="0"]')).toHaveAttribute('data-pick', /^2-/);
});

test('on a phone a turn during a season’s slide, or a slide during a turn, ends neither', async ({
  page,
}) => {
  await page.goto('/en');
  await phoneWidth(page, 375, 800);
  await expect(page.locator('html')).toHaveAttribute('data-started', '');
  // Pressed in the page, as Playwright's click waits for the moving list to stand still: the
  // second press as soon as the first move has begun, and both read two frames later, while
  // the season's rows leave and the apartment's cells fade.
  const leaving = '.weeks-bodies > [data-leaving]';
  const fading = '.weeks-grid [data-fading]';
  const press = (first: string, begun: string, then: string) =>
    page.evaluate(
      async ([first, begun, then, leaving, fading]) => {
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        // Slowed tenfold, so that neither move can end before the read on a slow engine.
        const slow = () => document.getAnimations().forEach((one) => (one.playbackRate = 0.1));
        document.querySelector<HTMLElement>(first)!.click();
        while (!document.querySelector(begun)) await frame();
        document.querySelector<HTMLElement>(then)!.click();
        slow();
        await frame();
        slow();
        await frame();
        const read = {
          leaving: document.querySelectorAll(leaving).length,
          fading: document.querySelectorAll(fading).length > 0,
        };
        document.getAnimations().forEach((one) => (one.playbackRate = 1));
        return read;
      },
      [first, begun, then, leaving, fading],
    );
  const turnButton = '.weeks-columns > :not(.elsewhere) [data-step="1"]';
  for (const [first, begun, then] of [
    ['.other-season', leaving, turnButton],
    [turnButton, fading, '.other-season'],
  ]) {
    expect(await press(first, begun, then), `${first} then ${then}`).toEqual({
      leaving: 1,
      fading: true,
    });
    await settled(page);
  }
});

test('the season button goes both ways, shares the season with the header and keeps the focus', async ({
  page,
}) => {
  await page.goto('/en');
  const start = await season(page);
  const card = () =>
    page.locator('.sheet').evaluate((element) => element.getBoundingClientRect().top + scrollY);
  const top = await card();
  // innerText leaves out the other season's hidden name.
  const heading = () => page.locator('.weeks h2').innerText();
  const first = await heading();
  await toOtherSeason(page);
  await expect(button(page)).toBeFocused();
  await expect(button(page)).toHaveAccessibleName(/^Current season: /);
  // The heading and the button keep their size, so the card does not move (Firefox may read
  // the same place through a 32-bit float).
  expect(await card()).toBeCloseTo(top, 2);
  await expect.poll(heading).not.toBe(first);
  await expect(
    page.getByRole('radio', { name: start === 'winter' ? 'Summer' : 'Winter' }),
  ).toBeChecked();
  await button(page).click();
  await expect(page.locator('html')).toHaveAttribute('data-season', start!);
  await expect(button(page)).toBeFocused();
  await expect.poll(heading).toBe(first);

  // The header's switch changes the list too.
  await page
    .locator(`.season-switch label[data-for=${start === 'winter' ? 'summer' : 'winter'}]`)
    .click();
  await expect(button(page)).toHaveAccessibleName(/^Current season: /);
});

test('the season button stands above the guests on a phone, at their first line’s end from 48rem', async ({
  page,
}) => {
  await page.goto('/en');
  await phoneWidth(page, 375, 800);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.querySelector('.other-season')!.getBoundingClientRect().bottom <
          document.querySelector('.guest-bar')!.getBoundingClientRect().top,
      ),
    )
    .toBe(true);

  // Four children's ages wrap the guests onto a second line.
  await page.setViewportSize({ width: 900, height: 800 });
  await page.locator('#children').click();
  await page.getByRole('option', { name: '4', exact: true }).click();
  await expect(page.locator('.guest-bar .age')).toHaveCount(4);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const [season, adults, head] = ['.other-season', '.guest-bar .count', '.weeks-head'].map(
          box,
        );
        const ages = box('.guest-bar .age:last-child');
        return {
          level: season.top === adults.top && season.height === adults.height,
          wrapped: ages.top > adults.bottom,
          atEnd: season.right > head.right - 1,
        };
      }),
    )
    .toEqual({ level: true, wrapped: true, atEnd: true });
});

test('the next season slides in from the right, and back from the left', async ({ page }) => {
  await page.goto('/en');
  await toOtherSeason(page);
  // The first frames of each move, read from the running animations.
  const moves = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .map((one) => (one.effect as KeyframeEffect).getKeyframes()[0]['translate'])
        .filter(Boolean),
    );
  // The application runs by now, so a click is not lost.
  await button(page).click();
  await expect
    .poll(moves)
    .toEqual([expect.stringMatching(/^0/), expect.stringMatching(/^-[\d.]+px/)]);
  await settled(page);
  await button(page).click();
  await expect
    .poll(moves)
    .toEqual([expect.stringMatching(/^0/), expect.stringMatching(/^[1-9][\d.]*px/)]);
});

test('the card moves to the new rows’ own height, so nothing jumps at the end', async ({
  page,
}) => {
  await page.goto('/en');
  await toOtherSeason(page);
  const bodies = page.locator('.weeks-bodies');
  // Both ways, so that one of them shrinks; the application runs by now.
  const size = () => bodies.evaluate((box) => box.getBoundingClientRect().height);
  for (let i = 0; i < 2; i++) {
    const before = await size();
    await button(page).click();
    // Read once the swap has started, which is a frame after the click.
    const end = await (
      await page.waitForFunction(() => {
        const box = document.querySelector('.weeks-bodies')!;
        if (!box.querySelector('[data-leaving]')) return false;
        const resize = box.getAnimations().at(-1);
        return [
          resize ? (resize.effect as KeyframeEffect).getKeyframes().at(-1)?.['height'] : null,
        ];
      })
    ).jsonValue();
    await settled(page);
    const after = await size();
    if (Math.abs(after - before) > 1) expect(parseFloat(String(end[0]))).toBeCloseTo(after, 0);
  }
});

// Under the header as after a jump to the apartments, or further down. The heading may move by
// rounding, for a frame or for good, but not on each frame of the change. The summer's rows are
// made short here: how many each season has changes with the day.
test('a switch above the list keeps the sections below it still', async ({ page }) => {
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/en?season=winter');
    await expect(page.locator('html')).toHaveAttribute('data-started', '');
    await page
      .locator('.weeks-bodies [data-for=summer] .weeks-month:not(:first-child)')
      .evaluateAll((months) => months.forEach((month) => month.remove()));
    for (const [id, below] of [
      ['apartments', 0],
      ['location', 300],
    ] as const) {
      const heading = page.locator(`#${id}`);
      await heading.evaluate((element, below) => {
        element.scrollIntoView({ behavior: 'instant' });
        scrollBy({ top: -below, behavior: 'instant' });
      }, below);
      for (const name of ['summer', 'winter']) {
        // The heading's place before the click and on each frame until the change has settled.
        const start = await heading.evaluate((element) => element.getBoundingClientRect().top);
        const tops = heading.evaluate(
          (element, name) =>
            new Promise<number[]>((resolve) => {
              const tops: number[] = [];
              const measure = () => {
                tops.push(element.getBoundingClientRect().top);
                const done = document.documentElement.dataset['season'] === name;
                if (done && !document.getAnimations().length) resolve(tops);
                else requestAnimationFrame(measure);
              };
              requestAnimationFrame(measure);
            }),
          name,
        );
        // By the pointer: a locator's click would scroll the label into view first.
        const box = (await page.locator(`.season-switch label[data-for=${name}]`).boundingBox())!;
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        const moved = [start, ...(await tops)];
        const steps = moved.filter((top, index) => index && top !== moved[index - 1]);
        const where = `${id}, ${name} at ${width}`;
        expect(steps.length, where).toBeLessThanOrEqual(2);
        expect(Math.max(...moved) - Math.min(...moved), where).toBeLessThanOrEqual(1);
      }
    }
  }
});

// The rows shown when the switch was made decide, also when the other season's rows, made short
// here, would end under the header.
test('a switch with the list’s last rows in view still moves them', async ({ page }) => {
  await page.goto('/en?season=winter');
  await expect(page.locator('html')).toHaveAttribute('data-started', '');
  await page.locator('.weeks-bodies').evaluate((box) => {
    box
      .querySelectorAll('[data-for=summer] .weeks-month:not(:first-child)')
      .forEach((month) => month.remove());
    const edge = document.querySelector('app-header')!.getBoundingClientRect().bottom;
    scrollBy({ top: box.getBoundingClientRect().bottom - edge - 10, behavior: 'instant' });
  });
  const box = (await page.locator('.season-switch label[data-for=summer]').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('.weeks-bodies [data-leaving]')).toHaveCount(1);
});

test('with reduced motion the season changes at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/en');
  await toOtherSeason(page);
  // Transitions such as the header's ground on scroll are not part of the change.
  const moves = () =>
    page.evaluate(() => document.getAnimations().filter((one) => !(one instanceof CSSTransition)));
  expect(await moves()).toHaveLength(0);
  await expect(page.locator('[data-leaving]')).toHaveCount(0);
});

test('on a phone the header’s buttons choose one apartment and clear the chosen week', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/en');
  await toOtherSeason(page);
  // The shown apartment's name and facts take the header row.
  await expect(header(page)).toHaveCount(1);
  await expect(header(page)).toContainText('Zirbe');
  await panel(page).locator('.stay:not(.elsewhere) .price').first().click();
  await expect(page.locator('.pick')).toBeVisible();
  await turn(page, -1).click();
  await expect(header(page)).toContainText('Ahorn');
  await expect(page.locator('.pick')).toHaveCount(0);
  await expect
    .poll(() => page.locator('html').evaluate((html) => html.scrollWidth - html.offsetWidth))
    .toBe(0);
});

// The grid focuses its active cell again when the header's button hides it, which scrolled to
// the new apartment's week. Pressed by coordinates: a locator's click would scroll by itself.
// Lärche has free weeks in both seasons; Zirbe is booked out in winter.
test('an apartment’s button keeps the page in place and the focus on itself, also after a chosen week', async ({
  page,
}, { project }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/en');
  await toOtherSeason(page);
  const press = async (target: Locator) => {
    const box = (await target.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await (project.use.hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  };
  // The list's last free week chosen and cleared, the header in view, then the switch.
  const switches = async (to: string, step: -1 | 1, by: () => Promise<void>) => {
    const price = panel(page).locator('.stay:not(.elsewhere) .price').last();
    // In the middle: at the window's lower edge the chosen week's bar would cover it.
    await price.evaluate((element) =>
      element.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    await press(price);
    await expect(page.locator('.pick')).toBeVisible();
    await press(price);
    await expect(page.locator('.pick')).toHaveCount(0);
    await header(page).evaluate((element) =>
      scrollBy({ top: element.getBoundingClientRect().top - 200, behavior: 'instant' }),
    );
    const before = await page.evaluate(() => scrollY);
    await by();
    await expect(header(page)).toContainText(to);
    await expect(turn(page, step)).toBeFocused();
    expect(await page.evaluate(() => scrollY)).toBe(before);
  };
  await press(turn(page, 1));
  await expect(header(page)).toContainText('Lärche');
  await switches('Ahorn', 1, () => press(turn(page, 1)));
  await switches('Lärche', -1, async () => {
    await turn(page, -1).focus();
    await page.keyboard.press('Enter');
  });
});

test('a season without prices is not open yet, and a season that has begun is full', async ({
  page,
}) => {
  await page.goto('http://localhost:4003/en');
  await expect(panel(page)).toHaveText(/No week of (Winter|Summer) [\d/]+ is free any more\./);
  await toOtherSeason(page);
  await expect(panel(page)).toHaveText(
    /The weeks of (Winter|Summer) [\d/]+ are not open yet\. They appear here as soon as their prices are set\./,
  );

  // The sentence's line sits where the first week's dates would.
  const line = (cell: Locator) =>
    cell.evaluate(
      (cell) =>
        cell.getBoundingClientRect().top +
        parseFloat(getComputedStyle(cell).paddingTop) -
        cell.closest('.sheet')!.getBoundingClientRect().top,
    );
  const sentence = await line(panel(page).locator('.weeks-empty'));
  await page.goto('/en');
  await toOtherSeason(page);
  await panel(page).locator('.weeks-more button').first().click();
  // The weeks the button shows take the focus once they are drawn: before, the first line is
  // the main weeks' first, a button's row lower.
  await expect(panel(page).locator('.weeks-row [data-pick^="0-"]').first()).toBeFocused();
  expect(await line(panel(page).getByRole('rowheader').first())).toBeCloseTo(sentence, 0);
});

test(
  'the list starts at the first week an apartment is free, whatever the guests, or at a linked week',
  { tag: '@any-engine' },
  async ({ page }) => {
    // Beds24 has every room taken for the first eight priced weeks from today and from the next
    // season's start; a season shown by date that ends within them is full.
    const site = 'http://localhost:4007';
    const rows = panel(page).locator('.weeks-row:not(.weeks-more)');
    const days = () => rows.getByRole('rowheader').allInnerTexts();
    for (const name of ['winter', 'summer']) {
      await page.goto(`${site}/en?season=${name}`);
      const empty = panel(page).locator('.weeks-empty');
      if (await empty.count()) {
        await expect(empty).toHaveText(/is free any more\./);
        continue;
      }
      await expect(rows.first().locator('.stay')).not.toHaveCount(0);
      // Weeks only too small for the guests keep their rows.
      const shown = await days();
      await page.goto(`${site}/en?season=${name}&adults=6`);
      expect(await days()).toEqual(shown);
      // A week of the first row where Beds24 has the usual bookings is booked here: linked, it is
      // shown chosen with the weeks after it.
      await page.goto(`/en?season=${name}`);
      await expect(page.locator('html')).toHaveAttribute('data-started', '');
      await rows.first().locator('.stay .price').first().click();
      await expect(page).toHaveURL(/arrival=/);
      const query = new URL(page.url()).search;
      await page.goto(`${site}/en${query}`);
      await expect(rows.first().locator('[aria-selected=true]')).toHaveText('booked');
      const linked = await days();
      expect(linked.slice(-shown.length)).toEqual(shown);
      expect(linked.length).toBeGreaterThan(shown.length);
      // The first week free here is the one the list started at.
      await expect(
        rows
          .filter({ has: page.locator('.stay') })
          .first()
          .getByRole('rowheader'),
      ).toHaveText(shown[0]);
      // Cleared, the week keeps its row and the rows after it, also in the other language.
      await expect(page.locator('html')).toHaveAttribute('data-started', '');
      await page.locator('.pick .bar-clear').click();
      await expect(rows.first().locator('[aria-selected=true]')).toHaveCount(0);
      expect(await days()).toEqual(linked);
      await toLanguage(page, 'Language: English', 'Deutsch');
      await expect(page.locator('html')).toHaveAttribute('lang', 'de-AT');
      await expect(rows).toHaveCount(linked.length);
    }
  },
);

test(
  'without Beds24 the list says it cannot be shown',
  { tag: '@any-engine' },
  async ({ page }) => {
    await page.goto('http://localhost:4001/en');
    await expect(page.getByText('The free weeks cannot be shown just now.')).toBeVisible();
  },
);

test(
  'a site with one season lists a year of weeks without a season button',
  { tag: '@any-engine' },
  async ({ page }) => {
    await page.goto('http://localhost:4002/it');
    await expect(
      page.getByRole('heading', { name: 'Settimane libere', exact: true }),
    ).toBeVisible();
    await expect(button(page)).toHaveCount(0);
    await expect(panel(page).locator('.stay[aria-selected]').first()).toBeAttached();
  },
);

test('the list passes axe in both seasons', async ({ page }) => {
  await page.goto('/en');
  for (let i = 0; i < 2; i++) {
    await settled(page);
    const { violations } = await new AxeBuilder({ page }).include('.weeks').analyze();
    expect(violations).toEqual([]);
    if (i === 0) await toOtherSeason(page);
  }
});
