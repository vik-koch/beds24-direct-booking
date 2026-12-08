import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { stepOf } from './weeks';

// Every page runs under the content policy (ADR 24): what it blocks would break the page, so the
// pages a guest sees are opened, their maps drawn, and every violation the browser reports named.
test('the pages, their maps and the booking step run without a policy violation', async ({
  page,
}) => {
  await page.addInitScript(() =>
    document.addEventListener('securitypolicyviolation', (event) =>
      console.error(`policy: ${event.effectiveDirective} ${event.blockedURI}`),
    ),
  );
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.text().startsWith('policy: ')) violations.push(message.text());
  });
  // CI's headless Firefox has no WebGL and draws no map: there the pages run without one.
  const webgl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
  for (const path of ['/en', '/de/wohnungen/zirbe', '/en/faq', '/en/picture-credits']) {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('data-started', '');
    await page.locator('footer').scrollIntoViewIfNeeded();
    if (webgl && path !== '/en/faq' && path !== '/en/picture-credits')
      await expect(page.locator('.location-map[data-drawn]')).toHaveCount(1, { timeout: 20000 });
  }
  await stepOf(page, '/en/apartments/laerche');
  await expect(page.locator('main form')).toBeVisible();
  expect(violations).toEqual([]);
});

test(
  'a page names a fresh nonce for its own scripts and hashes for the build’s, never unsafe-inline',
  { tag: '@any-engine' },
  async ({ request }) => {
    const policyOf = async (path: string) => {
      const response = await request.get(path);
      return { policy: response.headers()['content-security-policy'], html: await response.text() };
    };
    const first = await policyOf('/en/apartments/ahorn');
    const second = await policyOf('/en/apartments/ahorn');
    const nonce = (policy: string) => /'nonce-([^']+)'/.exec(policy)?.[1];
    expect(nonce(first.policy)).toBeTruthy();
    expect(nonce(first.policy)).not.toBe(nonce(second.policy));
    expect(first.policy).toMatch(/form-action 'self' http:\/\/localhost:4300/);
    expect(first.policy).toContain("frame-ancestors 'none'");
    expect(first.policy.match(/script-src [^;]*/)![0]).not.toContain('unsafe-inline');
    // A built page's file is served as it is, and may not be framed either.
    for (const path of ['/en/faq/index.html', '/index.csr.html']) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(200);
      expect(response.headers()['content-type'], path).toContain('text/html');
      expect(response.headers()['content-security-policy'], path).toContain(
        "frame-ancestors 'none'",
      );
    }
    // Each inline script runs by the request's nonce or by its hash; a page rendered at build time
    // has no nonce and runs by hashes alone.
    for (const { policy, html } of [first, await policyOf('/en/faq')])
      for (const [, attributes, text] of html.matchAll(
        /<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g,
      )) {
        if (/application\/(ld\+)?json/.test(attributes)) continue;
        const hash = `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
        const allowed = policy.includes(hash) || attributes.includes(`nonce="${nonce(policy)}"`);
        expect(allowed, text.slice(0, 80)).toBe(true);
      }
  },
);
