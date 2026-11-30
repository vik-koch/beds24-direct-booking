import { RenderMode, ServerRoute } from '@angular/ssr';
import site from '../content/generated/site';

// Pages with listings are rendered per request, the others once at build time.
export const serverRoutes: ServerRoute[] = [
  ...site.languages.flatMap(({ code, paths }) =>
    ['credits', ...site.pages].map((page) => ({
      path: `${code}/${paths[page]}`,
      renderMode: RenderMode.Prerender as const,
    })),
  ),
  ...site.languages.flatMap(({ code, paths }) =>
    [...new Set(site.apartments.flatMap(({ pages = [] }) => pages))].map((page) => ({
      path: `${code}/${paths.apartments}/:slug/${paths[page]}`,
      renderMode: RenderMode.Prerender as const,
      getPrerenderParams: async () =>
        site.apartments.filter(({ pages }) => pages?.includes(page)).map(({ slug }) => ({ slug })),
    })),
  ),
  // An apartment page renders the booking panel's view that the visitor's cookie names.
  ...site.languages.map(({ code, paths }) => ({
    path: `${code}/${paths.apartments}/*`,
    renderMode: RenderMode.Server as const,
    headers: { Vary: 'Cookie' },
  })),
  // It records a payment, and shows a booking no cache may keep.
  ...site.languages.map(({ code, paths }) => ({
    path: `${code}/${paths.confirmation}`,
    renderMode: RenderMode.Server as const,
    headers: { 'Cache-Control': 'no-store' },
  })),
  { path: '**', renderMode: RenderMode.Server },
];
