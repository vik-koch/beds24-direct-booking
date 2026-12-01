import { expect, test, type Page } from '@playwright/test';
import { phoneWidth } from './phone';

// Every control with an edge at rest: the booking panel's guest pills, the apartment tabs and the
// booking step's tick boxes all round, its fields below them. The home page's guest pills have
// none: their label, count and chevron mark them. Per control, the weakest of those sides against
// what it stands on, which WCAG 1.4.11 asks to be 3:1; a side not painted counts as 0.
const edges = (page: Page) =>
  page
    .locator(
      '.count:not(.guest-bar .count), .room-tabs span, .spartan-input, .spartan-textarea, .spartan-checkbox',
    )
    .evaluateAll((controls) => {
      const luminance = (color: string) => {
        const [r, g, b] = color
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map((c) =>
            +c / 255 <= 0.04045 ? +c / 255 / 12.92 : ((+c / 255 + 0.055) / 1.055) ** 2.4,
          );
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      // rgb() or an opaque rgba(); a colour with alpha would need blending, and none is used.
      const opaque = (color: string) => !/rgba\(.*, (0|0?\.\d+)\)$/.test(color);
      return controls
        .filter((control) => control.checkVisibility())
        .map((control) => {
          let ground = control.parentElement!;
          while (getComputedStyle(ground).backgroundColor === 'rgba(0, 0, 0, 0)')
            ground = ground.parentElement!;
          const back = luminance(getComputedStyle(ground).backgroundColor);
          const style = getComputedStyle(control);
          const sides = control.matches('.spartan-input, .spartan-textarea')
            ? ['bottom']
            : ['top', 'right', 'bottom', 'left'];
          const contrast = Math.min(
            ...sides.map((side) => {
              const color = style.getPropertyValue(`border-${side}-color`);
              const width = parseFloat(style.getPropertyValue(`border-${side}-width`));
              if (!width || !opaque(color)) return 0;
              const [light, dark] = [luminance(color), back].sort((a, b) => b - a);
              return (light + 0.05) / (dark + 0.05);
            }),
          );
          return { control: control.className.split(' ')[0] || control.tagName, contrast };
        });
    });

// The step of the first free week in the apartment's later season.
async function step(page: Page, path: string, book: string) {
  await page.goto(path);
  const later = await page.locator('.panel-season').last().getAttribute('data-for');
  const arrival = await page
    .locator(`.panel-season[data-for=${later}] .week:not(.full) .week-cell`)
    .first()
    .getAttribute('data-date');
  return `${path}/${book}?arrival=${arrival}&adults=2`;
}

test('every control’s edge reaches 3:1 against what it stands on, in both seasons and another theme', async ({
  page,
}) => {
  const sites = [
    { home: '/en', apartment: '/en/apartments/ahorn', book: 'book' },
    {
      home: 'http://localhost:4002/it',
      apartment: 'http://localhost:4002/it/appartamenti/castagno',
      book: 'prenota',
    },
  ];
  for (const { home, apartment, book } of sites) {
    const paths = [home, apartment, await step(page, apartment, book)];
    for (const path of paths)
      for (const season of ['winter', 'summer'])
        for (const width of [320, 1280]) {
          await page.goto(`${path}${path.includes('?') ? '&' : '?'}season=${season}`);
          await expect(page.locator('html')).toHaveAttribute('data-started', '');
          // The second site has summer only, which a winter link shows too: measured once.
          if ((await page.locator('html').getAttribute('data-season')) !== season) continue;
          await phoneWidth(page, width, 800);
          const found = await edges(page);
          const place = `${path} in ${season} at ${width}`;
          // From 48rem the home page has no tabs, so no control with an edge.
          if (path !== home || width < 768) expect(found.length, place).toBeGreaterThan(0);
          for (const edge of found) {
            expect(edge.contrast, `${place}: ${edge.control}`).toBeGreaterThanOrEqual(3);
          }
        }
  }
});
