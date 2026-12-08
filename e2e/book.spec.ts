import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { toLanguage } from './header';
import { stepOf, weekOf, weeksOf, type Season } from './weeks';

// A field by its name, by role: Firefox's driver crashes the page when a lookup by label meets
// brain's checkbox, whose aria-labelledby names the label that names it already.
// An amount as the page writes it in its language: "€ 1.669,50" or "€1,669.50".
const amountOf = (text: string, lang: string) =>
  Number(
    text
      .replace(/[^\d,.]/g, '')
      .replace(lang === 'de' ? /\./g : /,/g, '')
      .replace(',', '.'),
  );

const field = (page: Page, name: string) =>
  page
    .getByRole('textbox', { name, exact: true })
    .or(page.getByRole('combobox', { name, exact: true }));

// Each label's text, as read: its name and "(optional)" are two boxes, which innerText breaks.
const labels = async (page: Page) =>
  (await page.locator('form').locator('label[data-slot=field-label], legend').allInnerTexts()).map(
    (text) => text.replace(/\s+/g, ' '),
  );

// Haus Firn's questions, as Beds24 orders them: its mobile is internal, so not asked.
const firn = {
  en: [
    'First name',
    'Surname',
    'E-mail address',
    'Country',
    'Phone number',
    'Arrival time (optional)',
    'Message to your hosts (optional)',
  ],
  de: [
    'Vorname',
    'Nachname',
    'E-Mail-Adresse',
    'Land',
    'Telefonnummer',
    'Ankunftszeit (optional)',
    'Nachricht an die Gastgeber (optional)',
  ],
};

for (const [lang, path, guests, total] of [
  ['de', '/de/wohnungen/laerche', '2 Erwachsene, 1 Kind und 1 Baby', 'Gesamt'],
  ['en', '/en/apartments/laerche', '2 adults, 1 child and 1 baby', 'Total'],
] as const)
  test(`the booking step shows the stay, its total and Beds24's questions (${lang})`, async ({
    page,
    browser,
  }) => {
    const { arrival, step } = await stepOf(page, path, 'adults=2&child=5&child=1');
    // Rendered by the server, before the application starts.
    const fresh = await browser.newPage();
    await fresh.route(/\/main-[\w-]+\.js$/, () => undefined);
    const response = await fresh.goto(step, { waitUntil: 'commit' });
    expect(response!.status()).toBe(200);
    await expect(fresh.locator('.summary h2')).toHaveText('Lärche');
    await expect(fresh.locator('.summary .facts li')).toHaveText([/^2\s\D+$/, /^61\sm²\s*$/]);
    await expect(fresh.locator('.summary img:visible')).toHaveAttribute('alt', /\w/);
    // The days of arrival and departure, a week apart, with the hours Beds24 sets.
    await expect(fresh.locator('.dates dt')).toHaveText(
      lang === 'de' ? ['Anreise', 'Abreise', 'Gäste'] : ['Check-in', 'Check-out', 'Guests'],
    );
    await expect(fresh.locator('.dates dd')).toHaveText([
      /2\d\d\d$/,
      lang === 'de' ? '16:00 – 20:00 Uhr' : '16:00 – 20:00',
      /2\d\d\d$/,
      lang === 'de' ? 'bis 10:00 Uhr' : 'by 10:00',
      guests,
    ]);
    expect(await labels(fresh)).toEqual(firn[lang]);
    await fresh.close();

    await expect(page.locator('.total dt')).toHaveText(
      lang === 'de' ? ['Miete', 'Ortstaxe', total] : ['Rent', 'Local tax', total],
    );
    // The price, 49 of tax for two adults, and their sum: the child and the baby pay none.
    const [price, tax, sum] = (await page.locator('.total dd').allInnerTexts()).map((text) =>
      amountOf(text, lang),
    );
    expect(tax).toBe(49);
    expect(sum).toBeCloseTo(price + tax);
    expect(await labels(page)).toEqual(firn[lang]);
    await expect(
      page.getByRole('link', {
        name: lang === 'de' ? 'Mietbedingungen' : 'rental terms',
        exact: true,
      }),
    ).toHaveAttribute('href', `${lang === 'de' ? '/de/agb' : '/en/terms'}?child=5&child=1`);
    await expect(
      page.getByRole('button', { name: lang === 'de' ? 'Buchen und bezahlen' : 'Book and pay' }),
    ).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    // Rendered in the browser: the other language keeps the stay, and asks in its words.
    const [current, other, label] =
      lang === 'de'
        ? ['Sprache: Deutsch', 'English', 'Lärche: Book']
        : ['Language: English', 'Deutsch', 'Lärche: Buchen'];
    await toLanguage(page, current, other);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(label);
    await expect(page).toHaveURL(new RegExp(`\\?arrival=${arrival}&adults=2&child=5&child=1$`));
    expect(await labels(page)).toEqual(firn[lang === 'de' ? 'en' : 'de']);
  });

test("each field is asked as Beds24's question and the browser may fill it in", async ({
  page,
}) => {
  await stepOf(page, '/en/apartments/ahorn');
  // Haus Farn hides the first name, which is asked first, and asks the e-mail as optional, which
  // Stripe and the confirmation need; its note is internal.
  expect(await labels(page)).toEqual([
    'First name',
    'Surname',
    'E-mail address',
    'Country',
    'Phone number',
    'Arriving by',
    'Pillows (optional)',
    'Ski school from (optional)',
    'Arrival time (optional)',
    'Cot for a baby (optional)',
    'Message to your hosts (optional)',
    'I have read the house rules',
  ]);
  for (const [name, type, autocomplete] of [
    ['First name', 'text', 'given-name'],
    ['Surname', 'text', 'family-name'],
    ['E-mail address', 'email', 'email'],
    ['Phone number', 'tel', 'tel'],
    ['Ski school from (optional)', 'date', 'off'],
    ['Arrival time (optional)', 'time', 'off'],
  ]) {
    await expect(field(page, name)).toHaveAttribute('type', type);
    await expect(field(page, name)).toHaveAttribute('autocomplete', autocomplete);
  }
  await expect(field(page, 'Message to your hosts (optional)')).toHaveAttribute(
    'autocomplete',
    'off',
  );
  await expect(field(page, 'Country')).toHaveAttribute('autocomplete', 'country');
  // Countries by their names in the page's language, the value Beds24's code.
  await expect(field(page, 'Country').locator('option[value=AT]')).toHaveText('Austria');
  await expect(field(page, 'Arriving by').locator('option')).toHaveText([
    'Choose…',
    'Car',
    'Train',
    'Plane',
  ]);
  // A list, radio buttons on Beds24's own page, is a dropdown too.
  await expect(field(page, 'Pillows (optional)').locator('option')).toHaveText([
    'Choose…',
    'Soft',
    'Firm',
  ]);
  // The phone's example is a number of the page's language's region, then of the chosen country.
  await expect(field(page, 'Phone number')).toHaveAttribute('placeholder', '+44 7400 123456');
  await field(page, 'Country').selectOption('FR');
  await expect(field(page, 'Phone number')).toHaveAttribute('placeholder', '+33 6 12 34 56 78');
  await expect(page.getByRole('checkbox', { name: 'Cot for a baby (optional)' })).not.toBeChecked();
  await expect(field(page, 'Message to your hosts (optional)')).toHaveJSProperty(
    'tagName',
    'TEXTAREA',
  );

  // From 40rem short fields take half a row, two to a row in Beds24's order, and the others a
  // whole one; on a phone each takes its own.
  const wide = page.viewportSize()!.width >= 640;
  const top = async (name: string) => (await field(page, name).boundingBox())!.y;
  const row = async (one: string, other: string) =>
    expect(Math.abs((await top(one)) - (await top(other))) < 1).toBe(wide);
  await row('First name', 'Surname');
  await row('Country', 'Phone number');
  await row('Ski school from (optional)', 'Arrival time (optional)');
  const form = (await page.locator('.answers').boundingBox())!;
  const width = async (name: string) => (await field(page, name).boundingBox())!.width;
  expect((await width('Arrival time (optional)')) < form.width / 2).toBe(wide);
  expect(await width('E-mail address')).toBeGreaterThan(form.width * 0.9);
  const cot = (await page
    .getByRole('checkbox', { name: 'Cot for a baby (optional)' })
    .boundingBox())!;
  expect(cot.y).toBeGreaterThan(await top('Arrival time (optional)'));
});

test('the form names each error and its fix once the button is pressed, then as the guest types', async ({
  page,
  browserName,
}) => {
  await stepOf(page, '/en/apartments/ahorn');
  const email = field(page, 'E-mail address');
  const button = page.getByRole('button', { name: 'Book and pay' });
  const errors = page.locator('form hlm-field-error:visible');
  // Leaving a field shows no error, which would move the button under a pressing pointer.
  await email.fill('ada@');
  await email.blur();
  await expect(button).toBeVisible();
  await expect(errors).toHaveCount(0);
  await expect(page.locator('form [aria-invalid=true]')).toHaveCount(0);

  // Pressed with the e-mail still focused, as a guest does.
  await email.focus();
  await button.click();
  await expect(field(page, 'First name')).toBeFocused();
  await expect(errors).toHaveText([
    'Enter your first name.',
    'Enter your surname.',
    'Enter an e-mail address such as name@example.com.',
    'Choose your country.',
    'Enter your phone number.',
    'Choose an answer to “Arriving by”.',
    'Tick “I have read the house rules” to book.',
  ]);
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(email).toHaveAccessibleDescription(
    'Enter an e-mail address such as name@example.com.',
  );
  expect((await new AxeBuilder({ page }).include('form').analyze()).violations).toEqual([]);

  // Then each error follows the answer: a number written as at home is whole once its country is
  // chosen.
  const phone = 'Enter a full phone number, with its country code, such as +44 7400 123456.';
  await field(page, 'Phone number').fill('06 12 34 56 78');
  await expect(errors.nth(4)).toHaveText(phone);
  await field(page, 'Country').selectOption('FR');
  await expect(errors).toHaveCount(5);
  await field(page, 'Surname').fill('Lovelace 2');
  await expect(errors.nth(1)).toHaveText('Enter your surname in letters.');
  await email.fill('ada@example.com');
  await field(page, 'Ski school from (optional)').fill('2027-02-06');
  await expect(errors).toHaveCount(4);
  await expect(email).not.toHaveAttribute('aria-invalid');

  // Brain's checkbox does not link its error itself; the form does. In Firefox, Playwright's
  // driver crashes the page when it works out this box's name late in a test, so there the box is
  // found by its id and the link read in the DOM.
  const tick = 'Tick “I have read the house rules” to book.';
  if (browserName === 'firefox') {
    await expect(page.locator('#answer-custom6')).toHaveAttribute(
      'aria-describedby',
      'answer-custom6-error',
    );
    await expect(page.locator('#answer-custom6-error')).toHaveText(tick);
  } else
    await expect(
      page.getByRole('checkbox', { name: 'I have read the house rules' }),
    ).toHaveAccessibleDescription(tick);
});

test('the form is filled in and sent by keyboard', async ({ page }) => {
  await stepOf(page, '/en/apartments/ahorn');
  await field(page, 'First name').focus();
  for (const text of ['Ada', 'Lovelace', 'ada@example.com']) {
    await page.keyboard.type(text);
    await page.keyboard.press('Tab');
  }
  // The country by its first letters, as a dropdown takes them.
  await page.keyboard.type('Austria');
  await expect(field(page, 'Country')).toHaveValue('AT');
  await page.keyboard.press('Tab');
  await page.keyboard.type('+44 20 7946 0000');
  await page.keyboard.press('Tab');
  await expect(field(page, 'Arriving by')).toBeFocused();
  await page.keyboard.type('Train');
  await page.keyboard.press('Tab');
  await expect(field(page, 'Pillows (optional)')).toBeFocused();
  await page.keyboard.type('Firm');
  await expect(field(page, 'Pillows (optional)')).toHaveValue('1');
  // Through the date's and the time's parts, which take as many stops as the engine gives them.
  const cot = page.getByRole('checkbox', { name: 'Cot for a baby (optional)' });
  while (!(await cot.evaluate((box) => box === document.activeElement)))
    await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(cot).toBeChecked();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('checkbox', { name: 'I have read the house rules' })).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Book and pay' })).toBeFocused();
  // The answers go to the server, which would book the week: the post stops on its way there.
  await page.route(/\/book\?/, (route) =>
    route.request().method() === 'POST' ? route.abort() : route.fallback(),
  );
  const [request] = await Promise.all([
    page.waitForRequest((request) => request.method() === 'POST'),
    page.keyboard.press('Enter'),
  ]);
  const sent = new URLSearchParams(request.postData()!);
  expect(sent.get('answers.lastName')).toBe('Lovelace');
  expect(sent.get('answers.countrySelect')).toBe('AT');
  expect(sent.get('answers.custom1')).toBe('1');
  // A tick box sends "1" ticked, as Beds24 keeps it, and nothing left empty.
  expect(sent.get('answers.custom5')).toBe('1');
  expect(sent.get('answers.custom6')).toBe('1');
});

test("an apartment that Beds24's settings let the site not book shows no booking button", async ({
  page,
}) => {
  // On the e2e test site Fienile's house takes bookings on request, and Zonneterras's asks a
  // question without an Italian text; Vista's and Castagno's asks none of its own.
  for (const [slug, bookable] of [
    ['fienile', false],
    ['vista', true],
    ['castagno', true],
    ['zonneterras', false],
  ] as const) {
    const path = `http://localhost:4002/it/appartamenti/${slug}`;
    const arrival = await weekOf(page, path, 'free');
    await page.goto(`${path}?arrival=${arrival}`);
    await expect(page.locator('.panel .total')).toBeVisible();
    await expect(page.locator('.panel').getByRole('link', { name: 'Prenota' }), slug).toHaveCount(
      bookable ? 1 : 0,
    );
    await expect(page.locator('.panel').getByRole('button', { name: 'Prenota' })).toHaveCount(0);
    await page.goto(`${path}/prenota?arrival=${arrival}`);
    await expect(page.locator('main p').first()).toHaveText(
      bookable
        ? /Prenotando accettate/
        : 'Questo appartamento al momento non si può prenotare online.',
    );
  }
});

test("a closed apartment's panel says it cannot be booked online, before and after a week is chosen", async ({
  page,
}) => {
  for (const [path, text] of [
    [
      'http://localhost:4002/it/appartamenti/fienile',
      'Questo appartamento al momento non si può prenotare online.',
    ],
    [
      'http://localhost:4002/nl/appartementen/fienile',
      'Dit appartement is op dit moment niet online te boeken.',
    ],
  ] as const)
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const arrival = await weekOf(page, path, 'free');
      for (const query of ['', `?arrival=${arrival}`]) {
        await page.goto(path + query);
        const outcome = page.locator('.panel .outcome:visible');
        await expect(outcome.locator('.closed')).toHaveText(text);
        await expect(outcome.locator('.total')).toHaveCount(query ? 1 : 0);
        await expect(outcome.locator('button, a')).toHaveCount(0);
        // Nor does the phone's bar, shown while the panel is out of view, offer a way on.
        const bar = page.locator('.booking-bar');
        if (width === 320) await expect(bar).toBeVisible();
        await expect(bar.locator('.button')).toHaveCount(0);
        await expect
          .poll(() => page.locator('html').evaluate((html) => html.scrollWidth - html.offsetWidth))
          .toBe(0);
      }
    }
});

for (const [lang, path, invalid, taken, back] of [
  [
    'de',
    '/de/wohnungen/laerche',
    'Diese Adresse nennt keine Woche, die sich buchen lässt.',
    'Diese Woche ist nicht mehr frei',
    'Zurück zu Lärche',
  ],
  [
    'en',
    '/en/apartments/laerche',
    'This address names no week that can be booked.',
    'This week is no longer free',
    'Back to Lärche',
  ],
] as const)
  test(`a stay that cannot be booked says so and links back (${lang})`, async ({ page }) => {
    const step = `${path}/${lang === 'de' ? 'buchen' : 'book'}`;
    for (const query of ['', '?arrival=2020-01-04', '?arrival=2027-02-30', '?arrival=x']) {
      await page.goto(`${step}${query}`);
      await expect(page.locator('main p').first()).toHaveText(invalid);
      await expect(page.locator('main form')).toHaveCount(0);
      await expect(page.getByRole('link', { name: back })).toHaveAttribute(
        'href',
        `${path}#booking`,
      );
    }
    // A week booked since: back to the panel, which shows it chosen as blocked.
    const arrival = await weekOf(page, path, 'full');
    await page.goto(`${step}?arrival=${arrival}&adults=3`);
    await expect(page.locator('main h1')).toHaveText(taken);
    await expect(page.locator('html')).toHaveAttribute('data-started', '');
    const link = page.getByRole('link', { name: back });
    await expect(link).toHaveAttribute('href', new RegExp(`arrival=${arrival}&adults=3#booking$`));
    // The season switched to on the step goes with the link.
    const shown = await page.locator('html').getAttribute('data-season');
    const other = shown === 'winter' ? 'summer' : 'winter';
    await page.locator(`.season-switch label[data-for=${other}]`).click();
    await expect(link).toHaveAttribute('href', new RegExp(`&season=${other}#booking$`));
    await page.locator(`.season-switch label[data-for=${shown}]`).click();
    await expect(link).toHaveAttribute('href', new RegExp(`arrival=${arrival}&adults=3#booking$`));
    await link.click();
    await expect(page).toHaveURL(new RegExp(`arrival=${arrival}&adults=3#booking$`));
    await expect(page.locator('.panel')).toHaveAttribute('data-blocked', '');
    // On a phone the page opens at the panel; beside the content, where the panel stands at the
    // page's top, it stays there.
    await expect(page.locator('#booking-title')).toBeInViewport();
    if (page.viewportSize()!.width >= 1024)
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  });

test('a child without an age is asked for, and the server books no such stay', async ({ page }) => {
  const arrival = await weekOf(page, '/en/apartments/laerche', 'free');
  const step = `/en/apartments/laerche/book?arrival=${arrival}&child=4&child=`;
  await page.goto(step);
  await expect(page.locator('main h1')).toHaveText('A child’s age is missing');
  await expect(page.locator('main p').first()).toHaveText('Please choose each child’s age.');
  await expect(page.locator('main form')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Back to Lärche' })).toHaveAttribute(
    'href',
    `/en/apartments/laerche?arrival=${arrival}&child=4&child=#booking`,
  );
  const answer = await page.request.post(step, { form: posted, maxRedirects: 0 });
  expect(answer.headers()['location']).toBe(step);
});

test('more guests than the apartment takes are named on the booking step', async ({ page }) => {
  const arrival = await weekOf(page, '/en/apartments/zirbe', 'free');
  await page.goto(`/en/apartments/zirbe/book?arrival=${arrival}&adults=3`);
  await expect(page.locator('main h1')).toHaveText('Too small for 3 guests');
  await expect(page.locator('main p').first()).toHaveText(
    'Please choose fewer guests or another apartment.',
  );
  await expect(page.getByRole('link', { name: 'Back to Zirbe' })).toHaveAttribute(
    'href',
    `/en/apartments/zirbe?arrival=${arrival}&adults=3#booking`,
  );
});

test(
  'while Beds24 cannot be reached the booking step says booking is unavailable',
  { tag: '@any-engine' },
  async ({ page }) => {
    const response = await page.goto(
      'http://localhost:4001/en/apartments/zirbe/book?arrival=2027-01-02',
    );
    expect(response!.status()).toBe(503);
    await expect(page.locator('main p').first()).toHaveText(
      'This apartment cannot be booked online at the moment.',
    );
    await expect(page.locator('main form')).toHaveCount(0);
  },
);

test('a page of one message centres its heading under an icon hidden from screen readers', async ({
  page,
}) => {
  const free = await weekOf(page, '/en/apartments/zirbe', 'free');
  const full = await weekOf(page, '/en/apartments/laerche', 'full');
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const [path, heading] of [
      ['/en/no-such-page', 'Page not found'],
      ['/en/booking-confirmation', 'No booking found'],
      [
        'http://localhost:4005/en/booking-confirmation?session=cs_test_1',
        'Your payment cannot be checked yet',
      ],
      ['/en/apartments/laerche/book', 'No week to book'],
      [`/en/apartments/laerche/book?arrival=${full}`, 'This week is no longer free'],
      ['http://localhost:4001/en/apartments/zirbe/book?arrival=2027-01-02', 'Not bookable online'],
      [`/en/apartments/zirbe/book?arrival=${free}&adults=3`, 'Too small for 3 guests'],
      [`/en/apartments/zirbe/book?arrival=${free}&child=`, 'A child’s age is missing'],
    ]) {
      await page.goto(path);
      await expect(page.locator('main h1')).toHaveText(heading);
      const icon = page.locator('main .message-icon');
      await expect(icon.locator('ng-icon')).toHaveAttribute('aria-hidden', 'true');
      // The icon's and the heading's lines stand on the page's middle; nothing scrolls sideways.
      const offsets = await page.evaluate(() => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('main h1')!);
        const page = document.querySelector('main')!.getBoundingClientRect();
        const html = document.documentElement;
        return [document.querySelector('main .message-icon')!, range]
          .map((box) => box.getBoundingClientRect())
          .map(({ x, width }) => x + width / 2 - (page.x + page.width / 2))
          .concat(html.scrollWidth - html.offsetWidth);
      });
      for (const offset of offsets) expect(Math.abs(offset), `${path} at ${width}`).toBeLessThan(1);
      if (width === 320)
        expect((await new AxeBuilder({ page }).analyze()).violations, path).toEqual([]);
    }
  }
});

test('at 320 px the booking step does not scroll sideways, in both seasons', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ['/de/wohnungen/laerche', '/en/apartments/ahorn']) {
    const arrival = await weekOf(page, path, 'free');
    for (const season of ['winter', 'summer']) {
      const step = `${path}/${path.startsWith('/de') ? 'buchen' : 'book'}`;
      await page.goto(`${step}?arrival=${arrival}&adults=2&season=${season}`);
      await expect(page.locator('html')).toHaveAttribute('data-started', '');
      await page.locator('main button[type=submit]').click();
      await expect(page.locator('form hlm-field-error:visible').first()).toBeVisible();
      await expect
        .poll(() => page.locator('html').evaluate((html) => html.scrollWidth - html.offsetWidth))
        .toBe(0);
    }
  }
});

// Firefox draws its own picker button, which a page cannot hide, so there it takes the icon's
// place.
test("a date and a time show one picker icon, the site's or Firefox's own", async ({
  page,
  browserName,
}) => {
  await stepOf(page, '/en/apartments/ahorn');
  const icon = (type: string) => page.locator(`.spartan-control:has([type=${type}]) > ng-icon`);
  const firefox = browserName === 'firefox';
  for (const type of ['date', 'time']) {
    await expect(icon(type)).toBeVisible({ visible: !firefox });
    // Firefox's button, 0.8em wide to its centre, centred where the icon was: 1.625rem in.
    if (firefox)
      expect(
        await page.locator(`input[type=${type}]`).evaluate((input) => {
          const { paddingRight, fontSize } = getComputedStyle(input);
          return parseFloat(paddingRight) + 0.8 * parseFloat(fontSize);
        }),
      ).toBeCloseTo(26, 1);
  }
  await expect(page.locator('.spartan-control:has(select) > ng-icon').first()).toBeVisible();
});

// The simulator, as Beds24 and Stripe: what a test reads of it, and the holds it frees again.
const sim = 'http://localhost:4300';
const token = async (request: APIRequestContext, at = sim) => {
  const answer = await request.get(`${at}/v2/authentication/token`, {
    headers: { refreshToken: 'simulator' },
  });
  return { token: ((await answer.json()) as { token: string }).token };
};
const weekAfter = (arrival: string) =>
  new Date(Date.parse(arrival) + 7 * 864e5).toISOString().slice(0, 10);
const beds24 = async (
  request: APIRequestContext,
  bookings: object[],
  at = sim,
  path = 'v2/bookings',
) => {
  const posted = await request.post(`${at}/${path}`, {
    headers: await token(request, at),
    data: bookings,
  });
  return ((await posted.json()) as { new?: { id: number } }[])[0].new?.id ?? null;
};
const cancel = (request: APIRequestContext, id: number) =>
  beds24(request, [{ id, status: 'cancelled' }]);
const offered = async (request: APIRequestContext, roomId: number, arrival: string) => {
  const query = `roomId=${roomId}&arrival=${arrival}&departure=${weekAfter(arrival)}&numAdults=2`;
  const offers = await request.get(`${sim}/v2/inventory/rooms/offers?${query}`, {
    headers: await token(request),
  });
  return JSON.stringify(await offers.json()).includes('offerId');
};

test(
  'a week booked outside the site shows as booked once Beds24 reports it',
  { tag: '@any-engine' },
  async ({ page, request }) => {
    // The site whose Beds24 calls its webhook; its cache would keep the week free for 2 minutes.
    const [site, at] = ['http://localhost:4008', 'http://localhost:4304'];
    const path = `${site}/en/apartments/zirbe`;
    const hook = `${site}/beds24/booking`;
    expect((await request.post(hook)).status()).toBe(401);
    const wrong = { headers: { 'X-Webhook-Secret': 'wrong' } };
    expect((await request.post(hook, wrong)).status()).toBe(401);
    const arrival = await weekOf(page, path, 'free');
    const stay = { roomId: 9001011, arrival, departure: weekAfter(arrival) };
    const byHand = (bookings: object[]) => beds24(request, bookings, at, 'control-panel/bookings');
    const booking = (await byHand([stay]))!;
    const shown = (kind: 'free' | 'full') => async () =>
      (await weeksOf(page, path, kind)).includes(arrival);
    await expect.poll(shown('full'), { timeout: 10_000 }).toBe(true);
    await byHand([{ id: booking, status: 'cancelled' }]);
    await expect.poll(shown('free'), { timeout: 10_000 }).toBe(true);
  },
);

// Haus Firn's answers, for Lärche and Zirbe.
const answers = {
  en: ['First name', 'Surname', 'E-mail address', 'Phone number', 'Country'],
  de: ['Vorname', 'Nachname', 'E-Mail-Adresse', 'Telefonnummer', 'Land'],
};
async function fillIn(page: Page, lang: 'de' | 'en') {
  const [first, last, email, phone, country] = answers[lang];
  await field(page, first).fill('Ada');
  await field(page, last).fill('Lovelace');
  await field(page, email).fill('ada@example.com');
  await field(page, phone).fill('020 7946 0000');
  await field(page, country).selectOption('GB');
}
const posted = {
  'answers.firstName': 'Ada',
  'answers.lastName': 'Lovelace',
  'answers.email': 'ada@example.com',
  'answers.phone': '020 7946 0000',
  'answers.countrySelect': 'GB',
};

// A client address of the test's own, as the proxy forwards it, so that the step's limit on
// posts from one address counts no other test's.
const ownAddress = () => `10.${[1, 2, 3].map(() => Math.floor(Math.random() * 250)).join('.')}`;
const postFromOwnAddress = (page: Page) =>
  page.setExtraHTTPHeaders({ 'X-Forwarded-For': ownAddress() });

// The free weeks a test may hold: the later season's last first, away from the weeks other tests
// choose, as a hold shows in every page while the site's cache keeps it.
// The page lists a week in more than one place.
const holdable = async (page: Page, path: string, season?: Season) => [
  ...new Set((await weeksOf(page, path, 'free', season)).reverse()),
];

// Books a free week of the apartment through its form. Other tests book the same apartments at
// the same time, so each takes the later half of the holdable weeks in an order of its own, away
// from the first free week other tests take, and a week taken meanwhile gives way to the next.
// The summary's total, and the week.
async function book(
  page: Page,
  path: string,
  lang: 'de' | 'en',
  guests = 'adults=2',
  season?: Season,
) {
  const step = `${path}/${lang === 'de' ? 'buchen' : 'book'}`;
  await postFromOwnAddress(page);
  const all = await holdable(page, path, season);
  const later = all.slice(0, Math.ceil(all.length / 2)).sort(() => Math.random() - 0.5);
  const weeks = [...later, ...all.slice(later.length)];
  for (const arrival of weeks) {
    await page.goto(`${step}?arrival=${arrival}&${guests}`);
    if (!(await page.locator('main form').count())) continue;
    await expect(page.locator('html')).toHaveAttribute('data-started', '');
    await fillIn(page, lang);
    const total = amountOf(await page.locator('.total .sum dd').innerText(), lang);
    await page.locator('main button[type=submit]').click();
    await page.waitForURL((url) => url.port === '4300' || url.searchParams.has('problem'));
    if (new URL(page.url()).searchParams.get('problem') !== 'taken') return { arrival, total };
  }
  throw new Error(`no week of ${path} could be booked`);
}

// A test that frees its week and wants it back holds Zirbe, as a Lärche week freed for a moment
// is soon taken by another test's book().
const freed = '/en/apartments/zirbe';

for (const [lang, path, confirmation] of [
  ['de', '/de/wohnungen/laerche', '/de/buchungsbestaetigung'],
  ['en', '/en/apartments/laerche', '/en/booking-confirmation'],
] as const)
  test(`a booking goes on to pay the summary's total, a card asked only there (${lang})`, async ({
    page,
    request,
  }) => {
    await stepOf(page, path);
    await expect(page.locator('main form')).toBeVisible();
    await expect(page.locator('main [autocomplete^="cc-"]')).toHaveCount(0);
    const { arrival, total } = await book(page, path, lang);
    await expect(page).toHaveURL(/^http:\/\/localhost:4300\/simulated-checkout\/cs_/);
    const id = new URL(page.url()).pathname.split('/').pop();
    const session = await (
      await request.get(`${sim}/v1/checkout/sessions/${id}`, {
        headers: { Authorization: 'Bearer simulator' },
      })
    ).json();
    const booking = Number(session.metadata.booking);
    try {
      expect(session).toMatchObject({
        amount_total: Math.round(total * 100),
        currency: 'eur',
        locale: lang === 'de' ? 'de' : 'en-GB',
        client_reference_id: String(booking),
        success_url: `http://localhost:4000${confirmation}?session={CHECKOUT_SESSION_ID}&arrival=${arrival}`,
      });
      const cancel = new URL(session.cancel_url);
      expect(cancel.pathname).toBe(`${path}/${lang === 'de' ? 'buchen' : 'book'}`);
      expect(cancel.searchParams.get('cancelled')).toBe(session.metadata.attempt);
      await expect(page.locator('.total strong')).toBeVisible();
    } finally {
      await cancel(request, booking);
    }
  });

test('a week taken between the form and its post is named, and the form gives way', async ({
  page,
  request,
}) => {
  const path = '/en/apartments/laerche';
  // Taken by a hold of the test's own: one another test holds may be freed before the post.
  let held: number | null = null;
  await postFromOwnAddress(page);
  for (const arrival of await holdable(page, path)) {
    await page.goto(`${path}/book?arrival=${arrival}&adults=2`);
    if (!(await page.locator('main form').count())) continue;
    await expect(page.locator('html')).toHaveAttribute('data-started', '');
    await fillIn(page, 'en');
    const departure = weekAfter(arrival);
    held = await beds24(request, [
      { roomId: 9001012, status: 'new', arrival, departure, actions: { checkAvailability: true } },
    ]);
    if (held) break;
  }
  expect(held).not.toBeNull();
  try {
    const arrival = new URL(page.url()).searchParams.get('arrival');
    await page.getByRole('button', { name: 'Book and pay' }).click();
    await expect(page.locator('main h1')).toHaveText('This week is no longer free');
    await expect(page.locator('main form')).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('arrival')).toBe(arrival);
  } finally {
    await cancel(request, held!);
  }
});

test('while Stripe cannot be reached the post frees the week again and the form stays', async ({
  page,
  request,
}) => {
  const { arrival } = await book(page, 'http://localhost:4005/en/apartments/zirbe', 'en');
  await expect(page.locator('main p[role=alert]')).toHaveText(
    'The booking could not be completed just now, and no payment was started. Please try again in a few minutes.',
  );
  await expect(page.locator('main form')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // Its hold was cancelled. A test that holds the week meanwhile frees it before it ends.
  await expect.poll(() => offered(request, 9001011, arrival), { timeout: 20_000 }).toBe(true);
});

test(
  'while Beds24 fails at the post the form stays, saying no payment started',
  { tag: '@any-engine' },
  async ({ page }) => {
    // The site whose Beds24 serves the listings but fails a booking's price.
    const path = 'http://localhost:4006/de/wohnungen/laerche';
    await stepOf(page, path);
    await fillIn(page, 'de');
    await postFromOwnAddress(page);
    await page.getByRole('button', { name: 'Buchen und bezahlen' }).click();
    await expect(page.locator('main p[role=alert]')).toHaveText(
      'Die Buchung ließ sich gerade nicht abschließen; eine Zahlung wurde nicht begonnen. Bitte versuchen Sie es in ein paar Minuten noch einmal.',
    );
    await expect(page.locator('main form')).toBeVisible();
    expect(page.url()).toMatch(/^http:\/\/localhost:4006\/de\/wohnungen\/laerche\/buchen\?/);
    expect(new URL(page.url()).searchParams.get('problem')).toBe('busy');
  },
);

test(
  'the server checks the answers again and takes at most five posts an hour from one address',
  { tag: '@any-engine' },
  async ({ page, request }) => {
    const path = '/en/apartments/laerche';
    // A week booked already: each post reaches Beds24 and holds nothing.
    const step = `http://localhost:4000${path}/book?arrival=${await weekOf(page, path, 'full')}`;
    const address = ownAddress();
    const problem = async (form: Record<string, string>) => {
      const answer = await request.post(step, {
        form,
        headers: { 'X-Forwarded-For': address },
        maxRedirects: 0,
      });
      expect(answer.status()).toBe(303);
      return new URL(answer.headers()['location'], step).searchParams.get('problem');
    };
    // A host the site does not answer for gets no booking, as its payment would return there.
    const elsewhere = await request.post(step, {
      form: posted,
      headers: { 'X-Forwarded-For': address, Host: 'elsewhere.example' },
      maxRedirects: 0,
    });
    expect(elsewhere.status()).toBe(400);
    // Refused answers are not counted.
    expect(await problem({ ...posted, 'answers.email': 'ada@' })).toBe('answers');
    expect(await problem({ ...posted, 'answers.countrySelect': 'XX' })).toBe('answers');
    for (let post = 0; post < 5; post++) expect(await problem(posted)).toBe('taken');
    expect(await problem(posted)).toBe('limit');

    const arrival = await weekOf(page, path, 'free');
    for (const [returned, text] of [
      [
        'limit',
        'Several bookings have been started from your connection in the last hour. Please try again in an hour.',
      ],
      [
        'answers',
        'Some of your answers could not be taken, and nothing was booked. Please fill in the form again.',
      ],
    ]) {
      await page.goto(`${path}/book?arrival=${arrival}&problem=${returned}`);
      await expect(page.locator('main p[role=alert]')).toHaveText(text);
      await expect(page.locator('main form')).toBeVisible();
    }
  },
);

// A Checkout Session on the simulator, and a booking in its Beds24, as a test reads them.
const sessionOf = async (request: APIRequestContext, id: string) =>
  (
    await request.get(`${sim}/v1/checkout/sessions/${id}`, {
      headers: { Authorization: 'Bearer simulator' },
    })
  ).json();
const bookingOf = async (request: APIRequestContext, id: number) => {
  const answer = await request.get(
    `${sim}/v2/bookings?id=${id}&includeInvoiceItems=true&includeInfoItems=true`,
    { headers: await token(request) },
  );
  return ((await answer.json()) as { data: object[] }).data[0] as {
    status: string;
    numAdult: number;
    numChild: number;
    infoItems: { code: string; text: string }[];
    invoiceItems: { type: string; amount: number; description: string }[];
    notified: number;
  };
};
const checkoutId = (page: Page) => new URL(page.url()).pathname.split('/').pop()!;

for (const [lang, path, heading, guests, paid] of [
  [
    'de',
    '/de/wohnungen/laerche',
    'Ihre Buchung ist bestätigt',
    '2 Erwachsene, 1 Kind und 1 Baby',
    'Bezahlt',
  ],
  [
    'en',
    '/en/apartments/laerche',
    'Your booking is confirmed',
    '2 adults, 1 child and 1 baby',
    'Paid',
  ],
] as const)
  test(`a paid booking is confirmed once, however often its page loads (${lang})`, async ({
    page,
    request,
  }) => {
    const { arrival, total } = await book(page, path, lang, 'adults=2&child=5&child=1');
    const id = checkoutId(page);
    const booking = Number((await sessionOf(request, id)).metadata.booking);
    try {
      // Lärche counts the baby among the children, and Beds24 keeps both ages and the baby for the
      // host.
      expect(await bookingOf(request, booking)).toMatchObject({
        numAdult: 2,
        numChild: 2,
        infoItems: [
          { code: 'CHILDREN', text: '5, 1' },
          { code: 'BABIES', text: '1' },
        ],
      });
      await page.getByRole('button', { name: lang === 'de' ? /^Bezahlen/ : /^Pay/ }).click();
      await page.waitForURL(/\?session=/);
      expect(new URL(page.url()).searchParams.get('session')).toBe(id);
      await expect(page.locator('main h1')).toHaveText(heading);
      // Laid out as the booking step: the title where every page has it, from 64rem the card
      // beside the text, below it the text, the card and the way home in that order.
      await expect(page.locator('main .message-icon')).toHaveCount(0);
      const layout = () =>
        page.evaluate(() => {
          const box = (selector: string) =>
            document.querySelector(`main ${selector}`)!.getBoundingClientRect();
          const [title, text, card, home] = ['h1', '.paid-text', '.summary', '.paid-ways'].map(box);
          return matchMedia('(min-width: 64rem)').matches
            ? Math.round(card.top - title.bottom) === 20
            : text.bottom <= card.top && card.bottom <= home.top;
        });
      await expect.poll(layout).toBe(true);
      // The demo's text in two paragraphs.
      await expect(page.locator('main .paid-text p')).toHaveCount(2);
      const card = page.locator('main .summary');
      await expect(card.locator('h2')).toHaveText('Lärche');
      await expect(card.locator('.guests dd')).toHaveText(guests);
      await expect(card.locator('.dates')).toContainText(arrival.slice(0, 4));
      await expect(card.locator('.sum dt')).toHaveText(paid);
      expect(amountOf(await card.locator('.sum dd').innerText(), lang)).toBe(total);
      await expect(card.locator('.booking-number')).toContainText(String(booking));
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await expect(page.locator('html')).toHaveAttribute('data-started', '');
      expect(await page.evaluate(() => sessionStorage.getItem('booking'))).toBeNull();

      const recorded = {
        status: 'confirmed',
        notified: 1,
        invoiceItems: expect.arrayContaining([
          expect.objectContaining({
            type: 'payment',
            amount: total,
            description: lang === 'de' ? 'Kartenzahlung' : 'Paid by card',
          }),
        ]),
      };
      expect(await bookingOf(request, booking)).toMatchObject(recorded);
      expect((await sessionOf(request, id)).metadata.recorded).toBe('1');
      const reloaded = await page.reload();
      expect(reloaded?.status()).toBe(200);
      expect(reloaded?.headers()['cache-control']).toBe('no-store');
      await expect(page.locator('main h1')).toHaveText(heading);
      const after = await bookingOf(request, booking);
      expect(after).toMatchObject(recorded);
      expect(after.invoiceItems.filter(({ type }) => type === 'payment')).toHaveLength(1);
    } finally {
      await cancel(request, booking);
    }
  });

for (const [lang, stay, other] of [
  ['de', 'summer', 'winter'],
  ['en', 'winter', 'summer'],
] as const)
  test(`the confirmation opens in the stay's season, also on a reload (${lang}, ${stay})`, async ({
    page,
    request,
  }) => {
    const path = lang === 'de' ? '/de/wohnungen/laerche' : '/en/apartments/laerche';
    const { arrival } = await book(page, path, lang, 'adults=2', stay);
    const booking = Number((await sessionOf(request, checkoutId(page))).metadata.booking);
    try {
      // Meanwhile the guest looked at the other season in another tab, which the site remembers.
      const look = await page.context().newPage();
      await look.goto(`${path}?season=${other}`);
      await expect(look.locator('html')).toHaveAttribute('data-started', '');
      await look.close();
      // Only the inline script in the head runs.
      const scripts = /\/(main|chunk)-[\w-]+\.js$/;
      await page.route(scripts, () => undefined);
      await page.getByRole('button', { name: lang === 'de' ? /^Bezahlen/ : /^Pay/ }).click();
      await page.waitForURL(/\?session=/, { waitUntil: 'commit' });
      expect(new URL(page.url()).searchParams.get('arrival')).toBe(arrival);
      await expect(page.locator('html')).toHaveAttribute('data-script', '');
      await expect(page.locator('html')).toHaveAttribute('data-season', stay);
      await page.unroute(scripts);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-started', '');
      await expect(page.locator('html')).toHaveAttribute('data-season', stay);
      await expect(page.locator('main .summary')).toBeVisible();
      await page.locator(`.season-switch label[data-for=${other}]`).click();
      await expect(page.locator('html')).toHaveAttribute('data-season', other);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-season', other);
    } finally {
      await cancel(request, booking);
    }
  });

test("Checkout's way back frees the week and finds the step with the guest's answers", async ({
  page,
  request,
}) => {
  const path = freed;
  const { arrival } = await book(page, path, 'en');
  const id = checkoutId(page);
  const booking = Number((await sessionOf(request, id)).metadata.booking);
  try {
    await page.getByRole('button', { name: 'Cancel and go back' }).click();
    await page.waitForURL(/\/book\?/);
    expect(new URL(page.url()).searchParams.has('cancelled')).toBe(false);
    expect(new URL(page.url()).searchParams.get('arrival')).toBe(arrival);
    await expect(page.locator('html')).toHaveAttribute('data-started', '');
    await expect(field(page, 'First name')).toHaveValue('Ada');
    await expect(field(page, 'Country')).toHaveValue('GB');
    expect((await sessionOf(request, id)).status).toBe('expired');
    // The form stands again, the week not taken by the guest's own hold.
    expect((await bookingOf(request, booking)).status).toBe('cancelled');
  } finally {
    await cancel(request, booking);
  }
});

test("a guest back by the browser's button books the same week again", async ({
  page,
  request,
}) => {
  const path = freed;
  const { arrival } = await book(page, path, 'en');
  const first = await sessionOf(request, checkoutId(page));
  let second: { metadata: { booking: string } } | null = null;
  try {
    await page.goBack();
    await expect(page.locator('html')).toHaveAttribute('data-started', '');
    await expect(field(page, 'Surname')).toHaveValue('Lovelace');
    await page.locator('main button[type=submit]').click();
    await page.waitForURL(/simulated-checkout/);
    second = await sessionOf(request, checkoutId(page));
    expect(second!.metadata).toMatchObject({ arrival, attempt: first.metadata.attempt });
    expect((await sessionOf(request, first.id)).status).toBe('expired');
    expect((await bookingOf(request, Number(first.metadata.booking))).status).toBe('cancelled');
  } finally {
    await cancel(request, Number(first.metadata.booking));
    if (second) await cancel(request, Number(second.metadata.booking));
  }
});

test(
  'an unpaid, forged or missing session names no booking',
  { tag: '@any-engine' },
  async ({ page, request }) => {
    const created = await request.post(`${sim}/v1/checkout/sessions`, {
      headers: { Authorization: 'Bearer simulator' },
      form: {
        mode: 'payment',
        'line_items[0][price_data][currency]': 'eur',
        'line_items[0][price_data][unit_amount]': 100,
        'metadata[booking]': '70000001',
        success_url: 'http://localhost:4000/en/booking-confirmation',
      },
    });
    const { id } = await created.json();
    for (const query of [`?session=${id}`, '?session=cs_test_forged', '?session=../v2', '']) {
      const answer = await page.goto(`/en/booking-confirmation${query}`);
      expect(answer?.status()).toBe(200);
      await expect(page.locator('main h1')).toHaveText('No booking found');
      await expect(page.locator('main p').first()).toHaveText(
        'This address names no paid booking.',
      );
      await expect(page.locator('main .summary')).toHaveCount(0);
    }
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  },
);

test(
  'while Stripe cannot be reached the confirmation asks for a reload',
  { tag: '@any-engine' },
  async ({ page }) => {
    const answer = await page.goto(
      'http://localhost:4005/de/buchungsbestaetigung?session=cs_test_1',
    );
    expect(answer?.status()).toBe(503);
    await expect(page.locator('main h1')).toHaveText('Ihre Zahlung lässt sich noch nicht prüfen');
    await expect(page.locator('main p').first()).toHaveText(
      'Bitte laden Sie diese Seite in ein paar Minuten neu.',
    );
  },
);

test('a payment Beds24 cannot take yet is said, and recorded once Beds24 answers', async ({
  page,
  request,
}) => {
  // A week of the test's own, held as the booking step holds it, and paid on the simulator.
  const path = '/en/apartments/laerche';
  let booking: number | null = null;
  let arrival = '';
  for (arrival of await holdable(page, path)) {
    booking = await beds24(request, [
      {
        roomId: 9001012,
        status: 'new',
        arrival,
        departure: weekAfter(arrival),
        actions: { checkAvailability: true },
      },
    ]);
    if (booking) break;
  }
  expect(booking).not.toBeNull();
  try {
    const created = await request.post(`${sim}/v1/checkout/sessions`, {
      headers: { Authorization: 'Bearer simulator' },
      form: {
        mode: 'payment',
        'line_items[0][price_data][currency]': 'eur',
        'line_items[0][price_data][unit_amount]': 120_000,
        'metadata[booking]': String(booking),
        'metadata[room]': '9001012',
        'metadata[arrival]': arrival,
        'metadata[adults]': '3',
        'metadata[ages]': '[]',
        'metadata[attempt]': 'e2e-attempt',
        'metadata[language]': 'en',
        success_url: 'http://localhost:4000/en/booking-confirmation?session={CHECKOUT_SESSION_ID}',
      },
    });
    const { id } = await created.json();
    await request.post(`${sim}/simulated-checkout/${id}`, {
      form: { action: 'pay' },
      maxRedirects: 0,
    });
    // The site whose Beds24 refuses its token.
    await page.setViewportSize({ width: 320, height: 800 });
    const answer = await page.goto(`http://localhost:4001/en/booking-confirmation?session=${id}`);
    expect(answer?.status()).toBe(200);
    await expect(page.locator('main h1')).toHaveText('Your payment has arrived');
    // A text of one paragraph, as the demo's pending one is.
    await expect(page.locator('main .paid-text p')).toHaveCount(1);
    await expect(page.locator('main .message-icon')).toHaveCount(0);
    // On a phone the card runs from one edge of the screen to the other.
    expect(
      await page.locator('main .summary').evaluate((card) => {
        const { left, right } = card.getBoundingClientRect();
        const main = document.querySelector('main')!.getBoundingClientRect();
        return [left - main.left, right - main.right];
      }),
    ).toEqual([0, 0]);
    await expect(page.locator('main .summary .sum dd')).toHaveText('€1,200');
    await expect(page.locator('main .summary .guests dd')).toHaveText('3 adults');
    expect(await page.locator('html').evaluate((html) => html.scrollWidth - html.offsetWidth)).toBe(
      0,
    );
    expect((await bookingOf(request, booking!)).status).toBe('new');

    await page.goto(`/en/booking-confirmation?session=${id}`);
    await expect(page.locator('main h1')).toHaveText('Your booking is confirmed');
    expect(await bookingOf(request, booking!)).toMatchObject({ status: 'confirmed', notified: 1 });
  } finally {
    await cancel(request, booking!);
  }
});

test("the answers are kept as typed, in the fields before the page is painted, for another apartment's form too", async ({
  page,
}) => {
  const { step } = await stepOf(page, '/en/apartments/ahorn');
  await field(page, 'First name').fill('Ada');
  await field(page, 'Arriving by').selectOption({ label: 'Train' });
  await page.getByRole('checkbox', { name: 'I have read the house rules' }).click();
  // Kept as the application next renders.
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('booking'))).toContain('true');
  // Without the application, as the page is first painted.
  await page.route(/\/main-[\w-]+\.js$/, () => undefined);
  await page.goto(step, { waitUntil: 'commit' });
  await expect(page.locator('#answer-firstName')).toHaveValue('Ada');
  await expect(page.locator('#answer-custom1 option:checked')).toHaveText('Train');
  await expect(
    page.locator('#answer-custom6 [role=checkbox], [role=checkbox]#answer-custom6'),
  ).toHaveAttribute('aria-checked', 'true');
  await page.unroute(/\/main-[\w-]+\.js$/);
  await page.goto(step);
  await expect(page.locator('html')).toHaveAttribute('data-started', '');
  await expect(page.getByRole('checkbox', { name: 'I have read the house rules' })).toBeChecked();
  await expect(field(page, 'Arriving by')).toHaveValue('1');
  // Haus Firn asks the guest's fields too, and none of Haus Farn's own questions.
  await stepOf(page, '/en/apartments/laerche');
  await expect(field(page, 'First name')).toHaveValue('Ada');
  await expect(field(page, 'Surname')).toHaveValue('');
});

test('two tabs returning from one payment at once record it once', async ({ page, request }) => {
  await book(page, '/en/apartments/laerche', 'en');
  const id = checkoutId(page);
  const booking = Number((await sessionOf(request, id)).metadata.booking);
  try {
    const paid = await request.post(`${sim}/simulated-checkout/${id}`, {
      form: { action: 'pay' },
      maxRedirects: 0,
    });
    const back = paid.headers()['location'];
    const answers = await Promise.all([request.get(back), request.get(back)]);
    expect(answers.map((answer) => answer.status())).toEqual([200, 200]);
    const recorded = await bookingOf(request, booking);
    expect(recorded).toMatchObject({ status: 'confirmed', notified: 1 });
    expect(recorded.invoiceItems.filter(({ type }) => type === 'payment')).toHaveLength(1);
  } finally {
    await cancel(request, booking);
  }
});

test('a step that shows the week its tab holds as taken, as after Back, frees it once', async ({
  page,
  request,
}) => {
  const path = freed;
  const { arrival } = await book(page, path, 'en');
  const first = await sessionOf(request, checkoutId(page));
  const step = `${path}/book?arrival=${arrival}&adults=2`;
  try {
    // The site's cache takes the hold in after the post.
    await expect
      .poll(async () => (await (await request.get(step)).text()).includes('no longer free'))
      .toBe(true);
    await page.goto(step);
    await expect(page.locator('main form')).toBeVisible();
    await expect(field(page, 'First name')).toHaveValue('Ada');
    expect(new URL(page.url()).searchParams.has('cancelled')).toBe(false);
    expect((await sessionOf(request, first.id)).metadata.released).toBe('1');
    expect((await bookingOf(request, Number(first.metadata.booking))).status).toBe('cancelled');
  } finally {
    await cancel(request, Number(first.metadata.booking));
  }
});

test('a way back that Beds24 refused is tried again from the step, which then frees the week', async ({
  page,
  request,
}) => {
  const path = freed;
  const { arrival } = await book(page, path, 'en');
  const session = await sessionOf(request, checkoutId(page));
  const booking = Number(session.metadata.booking);
  const step = `${path}/book?arrival=${arrival}&adults=2`;
  try {
    await expect
      .poll(async () => (await (await request.get(step)).text()).includes('no longer free'))
      .toBe(true);
    // The site whose Beds24 refuses its token shares the simulator's Stripe: the session expires,
    // and the booking stays.
    const refused = await request.get(
      `http://localhost:4001${step}&cancelled=${session.metadata.attempt}`,
      { maxRedirects: 0 },
    );
    const back = new URL(refused.headers()['location'], 'http://localhost:4001');
    expect(back.searchParams.get('problem')).toBe('busy');
    expect(back.searchParams.has('cancelled')).toBe(false);
    expect((await sessionOf(request, session.id)).status).toBe('expired');
    expect((await bookingOf(request, booking)).status).toBe('new');

    await page.goto(`${step}&problem=busy`);
    await expect(page.locator('main p[role=alert]')).toHaveText(
      'The booking could not be completed just now, and no payment was started. Please try again in a few minutes.',
    );
    await expect(page.locator('main h1')).toHaveText('This week is no longer free');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('link', { name: 'Try again' }).click();
    await expect(page.locator('main form')).toBeVisible();
    await expect(field(page, 'First name')).toHaveValue('Ada');
    expect((await bookingOf(request, booking)).status).toBe('cancelled');
    expect((await sessionOf(request, session.id)).metadata.released).toBe('1');
  } finally {
    await cancel(request, booking);
  }
});

test('a way back the step takes on its own after Back, refused by Beds24, offers the retry too', async ({
  page,
  request,
}) => {
  const path = freed;
  const { arrival } = await book(page, path, 'en');
  const session = await sessionOf(request, checkoutId(page));
  const booking = Number(session.metadata.booking);
  const step = `${path}/book?arrival=${arrival}&adults=2`;
  try {
    await expect
      .poll(async () => (await (await request.get(step)).text()).includes('no longer free'))
      .toBe(true);
    // The step's own way back reaches the site whose Beds24 refuses its token, once. WebKit's
    // driver fulfils no redirect, so a page that refreshes to the answer's address stands in.
    await page.route(
      /cancelled=/,
      async (route) => {
        const url = new URL(route.request().url());
        url.port = '4001';
        const refused = await request.get(url.href, { maxRedirects: 0 });
        const busy = refused.headers()['location'];
        await route.fulfill({
          contentType: 'text/html',
          body: `<meta http-equiv="refresh" content="0; url=${busy}">`,
        });
      },
      { times: 1 },
    );
    await page.goto(step);
    await expect(page.locator('main p[role=alert]')).toHaveText(
      'The booking could not be completed just now, and no payment was started. Please try again in a few minutes.',
    );
    expect((await bookingOf(request, booking)).status).toBe('new');
    await page.getByRole('link', { name: 'Try again' }).click();
    await expect(page.locator('main form')).toBeVisible();
    await expect(field(page, 'First name')).toHaveValue('Ada');
    expect((await bookingOf(request, booking)).status).toBe('cancelled');
  } finally {
    await cancel(request, booking);
  }
});
