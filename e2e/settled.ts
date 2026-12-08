import { expect, type Page } from '@playwright/test';

// Ends the page's animations instead of waiting for them: on a loaded runner headless WebKit can
// draw nothing for seconds, and its transitions stand still with it (#494). Ending one may start
// the next, so until none is left.
export const settled = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(() => {
        const running = document.getAnimations();
        running.forEach((animation) => animation.finish());
        return running.length;
      }),
    )
    .toBe(0);
