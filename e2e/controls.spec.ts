import { expect, test, type Page } from '@playwright/test';
import { phoneWidth } from './phone';

// Every control with an edge at rest: the guests' pills, the apartment tabs, the booking step's
// fields and tick boxes. Per control, its edge's contrast against what it stands on, and whether
// that is the white card (WCAG 1.4.11 asks 3:1).
const edges = (page: Page) =>
  page
    .locator('.count, .room-tabs span, .spartan-input, .spartan-textarea, .spartan-checkbox')
    .evaluateAll((controls) => {
      const rgb = (color: string) =>
        color
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map(Number);
      const luminance = (color: string) => {
        const [r, g, b] = rgb(color).map((c) =>
          c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4,
        );
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const surface = getComputedStyle(document.documentElement).getPropertyValue(
        '--color-surface',
      );
      const probe = document.createElement('i');
      probe.style.color = surface;
      document.body.append(probe);
      const white = getComputedStyle(probe).color;
      probe.remove();
      return controls
        .filter((control) => control.checkVisibility())
        .map((control) => {
          let ground = control.parentElement!;
          while (getComputedStyle(ground).backgroundColor === 'rgba(0, 0, 0, 0)')
            ground = ground.parentElement!;
          const back = getComputedStyle(ground).backgroundColor;
          const [light, dark] = [
            luminance(getComputedStyle(control).borderTopColor),
            luminance(back),
          ].sort((a, b) => b - a);
          return {
            control: control.className.split(' ')[0] || control.tagName,
            onCard: back === white,
            contrast: Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100,
          };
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

test('every control with an edge stands on a card, its edge at 3:1, in both seasons and another theme', async ({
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
          await phoneWidth(page, width, 800);
          const found = await edges(page);
          const place = `${path} in ${season} at ${width}`;
          expect(found.length, place).toBeGreaterThan(0);
          for (const edge of found) {
            expect(edge.onCard, `${place}: ${edge.control}`).toBe(true);
            expect(edge.contrast, `${place}: ${edge.control}`).toBeGreaterThanOrEqual(3);
          }
        }
  }
});
