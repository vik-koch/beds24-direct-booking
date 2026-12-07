import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// The Content Security Policy every page is sent with (ADR 24). A script runs if it is a file of
// the site's own, if it is one the build wrote into a page, by its hash, or if it carries the
// nonce of the request that rendered its page.

// The inline scripts of the pages the build wrote: index.html's, and those of the pages rendered at
// build time. They are the build's own, from the repository's content, so their hashes admit
// nothing injected. JSON is data, which a policy does not govern.
export function buildHashes(...dirs: string[]): string[] {
  const pages = dirs.flatMap((dir) =>
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((file) => /(^|\/)index(\.server)?\.html$/.test(file))
      .map((file) => readFileSync(join(dir, file), 'utf8')),
  );
  const scripts = pages.flatMap((html) =>
    [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)]
      .filter(([, attributes]) => !/\btype="application\/(ld\+)?json"/.test(attributes))
      .map(([, , text]) => text),
  );
  return [...new Set(scripts)].map(
    (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`,
  );
}

export const nonce = () => randomBytes(16).toString('base64');

// Stripe Checkout's page, where the booking step's form post is redirected; the simulator's
// own instead where STRIPE_URL points at it.
const checkout = process.env['STRIPE_URL']
  ? new URL(process.env['STRIPE_URL']).origin
  : 'https://checkout.stripe.com';

// Styles stay inline: icons and the map write style attributes, and a style runs no code.
export const policy = (hashes: string[], nonce: string) =>
  [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' ${hashes.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    `form-action 'self' ${checkout}`,
    "frame-ancestors 'none'",
  ].join('; ');
