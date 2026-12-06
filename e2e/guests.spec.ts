import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

// The demo's apartments by their totals, any of them adults: Zirbe 2 and asks for no children,
// Lärche 4 and Ahorn 6. A child under 2 is a baby, who counts only in Lärche; one comes along, but
// not to Zirbe. The server dates the seasons by today;
// the simulator prices every season ahead of today, so the next season always has free weeks.
const weeks = (page: Page) => page.locator('.weeks-body:visible');
const column = (page: Page, index: number, kind = '[role=gridcell]') =>
  weeks(page).locator(`${kind}[aria-colindex="${index + 2}"]`);
const settled = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);

// Controls used before the application has started are outside what the site supports, and
// data-smooth cannot tell: the head's script sets it before Angular runs.
async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('data-started', '');
}

async function toOtherSeason(page: Page) {
  const before = await page.locator('html').getAttribute('data-season');
  await expect(page.locator('html')).toHaveAttribute('data-started', '');
  await page.locator('.other-season').first().click();
  await expect(page.locator('html')).not.toHaveAttribute('data-season', before!);
  await settled(page);
}

// By keyboard: Enter opens the list at the current count, the arrows move, Enter takes it.
async function pickCount(page: Page, id: 'adults' | 'children', value: number) {
  const select = page.locator(`#${id}`);
  const from = Number(await select.innerText());
  await select.focus();
  await page.keyboard.press('Enter');
  // The list shows at once and marks its current option a render later.
  await expect(select).toHaveAttribute('aria-activedescendant', /./);
  for (let i = 0; i < Math.abs(value - from); i++)
    await page.keyboard.press(value > from ? 'ArrowDown' : 'ArrowUp');
  await page.keyboard.press('Enter');
  await expect(select).toHaveText(String(value));
}

for (const width of [1280, 320]) {
  test(`without a choice nothing is marked and the address stays bare, at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, '/de');
    await expect(page.locator('#adults')).toHaveText('2');
    await expect(page.locator('#children')).toHaveText('0');
    await expect(page.getByText('zu klein', { exact: true })).toHaveCount(0);
    await expect(page.locator('.teaser-price', { hasText: 'Zu klein' })).toHaveCount(0);
    await expect(page.locator('.teaser h3 a').first()).toHaveAttribute(
      'href',
      '/de/wohnungen/zirbe',
    );
    // A choice back at two adults leaves the address as it was.
    await pickCount(page, 'adults', 3);
    await expect(page).toHaveURL(/\/de\?adults=3$/);
    await pickCount(page, 'adults', 2);
    await expect(page).toHaveURL(/\/de$/);
  });

  test(`a group too big for some apartments marks their columns and cards, at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, '/en?adults=3&child=5&child=8&child=1');
    const headers = page.locator('.weeks-columns [role=columnheader]:not(:first-child)');
    // On a phone, the header's button turns to the named apartment.
    const shown = page.locator('.weeks-columns > :not(.elsewhere)');
    const show = async (name: string) => {
      while ((await shown.locator('.weeks-name').innerText()) !== name)
        await shown.locator('[data-step="1"]').click();
    };
    // The header names the apartment and its note once, for the cells below it.
    await expect
      .poll(() =>
        headers.evaluateAll((all) => all.map((one) => one.ariaLabel!.replaceAll('\u00a0', ' '))),
      )
      .toEqual([
        'Zirbe · Too small for 5 guests',
        // Lärche counts the baby.
        'Lärche · Too small for 6 guests',
        'Ahorn · Up to 6 guests · 96 square metres',
      ]);
    for (const season of ['shown', 'other']) {
      if (season === 'other') await toOtherSeason(page);
      // In its last week the shown season may have no week left to offer.
      if (await weeks(page).locator('.weeks-empty').count()) continue;
      // On a phone the header's button shows each apartment's column in turn. A small one's
      // weeks keep their price or "booked", and none can be chosen.
      for (const [index, note] of [5, 6, 0].entries()) {
        const small = note > 0;
        if (width < 768) await show(['Zirbe', 'Lärche', 'Ahorn'][index]);
        const cells = column(page, index);
        await expect(headers.nth(index).locator('.small-note:not(.invisible)')).toHaveText(
          small ? [`Too small for ${note} guests`] : [],
        );
        await expect(cells.first()).toHaveText(/^(booked|€[\d,.]+)$/);
        if (small) await expect(cells.locator('.price')).toHaveCount(0);
      }
    }
    const cards = page.locator('.teaser-price');
    await expect(cards.nth(0)).toHaveText('Too small for 5 guests');
    await expect(cards.nth(1)).toHaveText('Too small for 6 guests');
    await expect(cards.nth(2).locator(':scope > :visible')).toHaveText(
      /^ ?from €[\d,.]+ a week ?$/,
    );
    // Such a cell is reached by keyboard and announced by its price or as booked, and neither
    // Enter, Space nor a click chooses it or clears a chosen week. The next season, shown now,
    // always has weeks. A phone shows one apartment at a time, and a change of apartment clears
    // the week.
    const wide = width >= 768;
    const chosen = column(page, 2, '.stay').first();
    if (wide) {
      await chosen.locator('.price').click();
      await expect(page.locator('.pick output')).toContainText('Ahorn');
      // Past the button to the weeks before the main weeks.
      await page.locator('#child-3').focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(chosen).toBeFocused();
      await page.keyboard.press('Home');
    } else {
      // From Ahorn round to Zirbe; the focus stays on the button.
      await show('Ahorn');
      await shown.locator('[data-step="1"]').click();
      await expect(shown.locator('.weeks-name')).toHaveText('Zirbe');
      await expect(shown.locator('[data-step="1"]')).toBeFocused();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
    }
    const cell = page.locator(':focus');
    await expect(cell).toHaveAttribute('aria-colindex', '2');
    await expect(cell).toHaveAccessibleName(/^(booked|€[\d,.]+)$/);
    for (const key of ['Enter', ' ']) await page.keyboard.press(key);
    await cell.click();
    await expect(cell).not.toHaveAttribute('aria-selected', 'true');
    if (wide) {
      await expect(chosen).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator('.pick output')).toContainText('Ahorn');
    } else await expect(page.locator('.pick')).toHaveCount(0);
    // Mid cross-fade the cells' text is paler than it settles.
    await settled(page);
    const axe = await new AxeBuilder({ page }).include('.weeks').analyze();
    expect(axe.violations).toEqual([]);
  });
}

test('the note says why an apartment is too small, and the header keeps its height', async ({
  page,
}) => {
  const headers = page.locator('.weeks-columns [role=columnheader]:not(:first-child)');
  const notes = page.locator('.weeks-columns .small-note:not(.invisible)');
  const height = async () => (await page.locator('.weeks-columns').boundingBox())!.height;
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, '/en');
    const before = await height();
    // A baby: Zirbe takes none.
    await open(page, '/en?child=0');
    await expect(notes).toHaveText(['No room for a baby']);
    await expect(headers.first()).toHaveAttribute('aria-label', 'Zirbe · No room for a baby');
    await expect(page.locator('.teaser-price').first()).toHaveText('No room for a baby');
    expect(await height(), `${width} px`).toBeCloseTo(before, 1);
    // Two babies: one more than any apartment takes.
    await open(page, '/en?child=0&child=1');
    await expect(notes).toHaveText([
      'No room for a baby',
      'Room for one baby only',
      'Room for one baby only',
    ]);
    expect(await height(), `${width} px`).toBeCloseTo(before, 1);
    // The most guests the counts offer, too many even for Ahorn, measured on a phone with its
    // column shown. A child without an age counts as a guest.
    await open(page, '/en');
    if (width < 768)
      await page.locator('.weeks-columns > :not(.elsewhere) [data-step="-1"]').click();
    await expect(headers.nth(2)).toBeVisible();
    // The demo's other columns already hold the row's height, so the room kept is checked too.
    await expect(headers.nth(2).locator('.small-note.invisible')).toContainText([
      'Too small for 7 guests',
    ]);
    const ahorn = await height();
    // By pointer: the keys' long way down races the list's marking of its current option.
    for (const [id, value] of [
      ['adults', '6'],
      ['children', '1'],
    ]) {
      await page.locator(`#${id}`).click();
      await page.getByRole('option', { name: value, exact: true }).click();
      await expect(page.locator(`#${id}`)).toHaveText(value);
    }
    await expect(notes.last()).toHaveText('Too small for 7 guests');
    await expect(notes.last()).toBeVisible();
    expect(await height(), `Ahorn at ${width} px`).toBeCloseTo(ahorn, 1);
  }
  // Four apartments with long names: the narrow columns wrap the note in the room kept for it.
  for (const width of [320, 850, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, 'http://localhost:4002/it');
    const before = await height();
    await pickCount(page, 'adults', 3);
    await expect(notes.first()).toHaveText('Troppo piccolo per 3 ospiti');
    expect(await height(), `four at ${width} px`).toBeCloseTo(before, 1);
  }
});

test('a week chosen in an apartment that becomes too small stays chosen as blocked', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, '/de');
  await toOtherSeason(page);
  const stay = column(page, 1, '.stay').first();
  await stay.locator('.price').click();
  const bar = page.locator('.pick .booking-bar');
  await expect(bar.getByRole('link', { name: 'Weiter' })).toBeVisible();
  // Too many guests: the week stays chosen, the bar says why and offers only the cross.
  await pickCount(page, 'children', 3);
  const chosen = column(page, 1, '[aria-selected=true]');
  await expect(chosen).toHaveText(/^€\s[\d.,]+$/);
  await expect(chosen.locator('.price')).toHaveCount(0);
  await expect(bar.locator('.bar-parts > span, output small')).toHaveText([
    'Lärche',
    'zu klein',
    /Sa\./,
  ]);
  await expect(bar.getByRole('link')).toHaveCount(0);
  await expect(bar.getByRole('button')).toHaveAccessibleName('Gewählte Woche aufheben');
  await expect(page).toHaveURL(/apartment=laerche&arrival=/);
  // Fewer guests again: the same week can be booked.
  await pickCount(page, 'children', 0);
  await expect(chosen.locator('.price')).toBeVisible();
  await expect(bar.getByRole('link', { name: 'Weiter' })).toBeVisible();
});

test('the chosen week’s bar leaves the tourist tax to the apartment’s page and carries the guests', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, '/de?adults=4&child=3&child=5&child=0');
  await toOtherSeason(page);
  const stay = column(page, 2, '.stay').first();
  const price = Number((await stay.innerText()).replace(/[^\d,]/g, '').replace(',', '.'));
  await stay.locator('.price').click();
  const shown = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' })
    .format(price)
    .replace(',00', '');
  await expect(page.locator('.pick .bar-parts > span, .pick output small')).toHaveText([
    'Ahorn',
    shown,
    /Sa\./,
  ]);
  await expect(page.locator('.pick a')).toHaveAttribute(
    'href',
    /&adults=4&child=3&child=5&child=0$/,
  );
});

test('the choice follows the visitor to another page, a reload and the other language', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, '/de?adults=3');
  await page.locator('.teaser h3 a', { hasText: 'Lärche' }).click();
  await expect(page).toHaveURL(/\/de\/wohnungen\/laerche\?adults=3$/);
  await expect(page.locator('#adults')).toHaveText('3');
  await expect(page.locator('.wordmark a')).toHaveAttribute('href', '/de?adults=3');
  await page.reload();
  await expect(page.locator('#adults')).toHaveText('3');
  // Through the header's language menu, or the sheet where the header is folded; the sheet's
  // button by its coordinates, as a locator's click scrolls the sticky header.
  const sheet = page.locator('.header-narrow .icon-button');
  if (await sheet.isVisible()) {
    const box = (await sheet.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  } else {
    const menu = page.getByRole('button', { name: 'Sprache: Deutsch' });
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
  }
  await page.getByRole('link', { name: 'English' }).click();
  await expect(page).toHaveURL(/\/en\/apartments\/laerche\?adults=3$/);
  await expect(page.locator('#adults')).toHaveText('3');
  await expect(page.locator('app-header a').first()).toHaveAttribute('href', '/en?adults=3');
  await expect(page.locator('app-footer a[href*="/en/"]').first()).toHaveAttribute(
    'href',
    /\?adults=3$/,
  );
});

test('an address beyond what any apartment takes is held to it, in the page and the address', async ({
  page,
}) => {
  for (const [query, adults, children, kept] of [
    ['adults=100', '6', '0', '?adults=6'],
    ['adults=0', '1', '0', '?adults=1'],
    ['adults=-1' + '&child=7'.repeat(9), '1', '6', '?adults=1' + '&child=7'.repeat(6)],
    ['adults=abc', '1', '0', '?adults=1'],
    ['adults=2&child=x&child=4', '2', '2', '?child=&child=4'],
    ['adults=2', '2', '0', ''],
  ]) {
    await open(page, `/de?${query}#freie-wochen`);
    await expect(page.locator('#adults')).toHaveText(adults);
    await expect(page.locator('#children')).toHaveText(children);
    await expect.poll(() => new URL(page.url()).search).toBe(kept);
    expect(new URL(page.url()).hash).toBe('#freie-wochen');
  }
});

test('each child has an age select, and a baby counts towards the guests only in Lärche', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, '/en?adults=4');
  await pickCount(page, 'children', 2);
  // Both unset, each named for its child; the address keeps them unset.
  const ages = page.locator('.guest-bar .age button');
  await expect(ages).toHaveText(['Age?', 'Age?'], { useInnerText: true });
  await expect(ages.nth(0)).toHaveAccessibleName('Age of child 1');
  await expect(ages.nth(1)).toHaveAccessibleName('Age of child 2');
  await expect(page).toHaveURL(/\?adults=4&child=&child=$/);
  // Unset, they count: six guests are too many for Lärche.
  const cards = page.locator('.teaser-price');
  await expect(cards.nth(1)).toHaveText('Too small for 6 guests');
  // By keyboard, from the first age, which is 0 at the top of the list.
  await ages.nth(0).focus();
  await page.keyboard.press('Enter');
  await expect(ages.nth(0)).toHaveAttribute('aria-activedescendant', /./);
  await page.keyboard.press('Enter');
  await expect(ages.nth(0)).toHaveText('0 years');
  await ages.nth(1).click();
  await page.getByRole('option', { name: '7 years', exact: true }).click();
  await expect(page).toHaveURL(/\?adults=4&child=0&child=7$/);
  // Five guests and a baby, whom Lärche counts and Zirbe and Ahorn do not.
  await expect(cards.nth(1)).toHaveText('Too small for 6 guests');
  await pickCount(page, 'adults', 3);
  await expect(cards.nth(1)).toHaveText('Too small for 5 guests');
  await expect(cards.nth(2).locator(':scope > :visible')).toHaveText(/^ ?from €[\d,.]+ a week ?$/);
  await expect(cards.nth(0)).toHaveText('Too small for 4 guests');
  await page.reload();
  await expect(ages).toHaveText(['0 years', '7 years']);
  // On to an apartment and back.
  await page.locator('.teaser h3 a', { hasText: 'Lärche' }).click();
  await expect(page).toHaveURL(/\/en\/apartments\/laerche\?adults=3&child=0&child=7$/);
  await expect(page.locator('.panel .age button')).toHaveText(['0 years', '7 years']);
  await page.goBack();
  await expect(ages).toHaveText(['0 years', '7 years']);
  const axe = await new AxeBuilder({ page }).include('.guest-bar').analyze();
  expect(axe.violations).toEqual([]);
});

test('at 320 px two ages stand side by side and the bar does not scroll sideways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, '/de?child=17&child=&child=3&child=1');
  const ages = page.locator('.guest-bar .age');
  await expect(ages).toHaveCount(4);
  const [a, b, c] = await Promise.all([0, 1, 2].map((i) => ages.nth(i).boundingBox()));
  expect(a!.y).toBe(b!.y);
  expect(c!.y).toBeGreaterThan(a!.y);
  // An age chosen moves nothing.
  const place = async () => {
    const [first, second] = await Promise.all([0, 1].map((i) => ages.nth(i).boundingBox()));
    return { ...second, y: second!.y - first!.y };
  };
  const before = await place();
  await ages.nth(1).locator('button').click();
  // Each age in the list stands under the pill's, and the list is as wide as the pill.
  const option = page.getByRole('option', { name: '17 Jahre', exact: true });
  const first = async (locator: Locator) => (await locator.locator('.years').boundingBox())!;
  // Polled, while the list may still be placed.
  await expect.poll(async () => (await first(option)).x).toBe((await first(ages.nth(1))).x);
  await expect
    .poll(async () => (await page.locator('.spartan-select-content').boundingBox())!.width)
    .toBe((await ages.nth(1).locator('button').boundingBox())!.width);
  await option.click();
  await expect(ages.nth(1).locator('button')).toHaveText('17 Jahre');
  expect(await place()).toEqual(before);
  expect(await page.locator('html').evaluate((html) => html.scrollWidth - html.offsetWidth)).toBe(
    0,
  );
});
