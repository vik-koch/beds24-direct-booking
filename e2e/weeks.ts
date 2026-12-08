import { expect, type Page } from '@playwright/test';

export type Season = 'winter' | 'summer';

// The free or the booked weeks of the apartment's season, the later one by default, as its page
// offers them.
export async function weeksOf(page: Page, path: string, kind: 'free' | 'full', season?: Season) {
  await page.goto(path);
  const shown = season ?? (await page.locator('.panel-season').last().getAttribute('data-for'))!;
  const cells = page.locator(
    `.panel-season[data-for=${shown}] .week${kind === 'full' ? '.full' : ':not(.full)'} .week-cell`,
  );
  return (await cells.evaluateAll((all) => all.map((cell) => cell.dataset['date']!))) as string[];
}
export const weekOf = async (page: Page, path: string, kind: 'free' | 'full') =>
  (await weeksOf(page, path, kind))[0];

// The step of a free week of the apartment, once the application has started.
export async function stepOf(page: Page, path: string, query = 'adults=2') {
  const arrival = await weekOf(page, path, 'free');
  const step = `${path}/${path.includes('/de/') ? 'buchen' : 'book'}?arrival=${arrival}&${query}`;
  await page.goto(step);
  await expect(page.locator('html')).toHaveAttribute('data-started', '');
  return { arrival, step };
}
