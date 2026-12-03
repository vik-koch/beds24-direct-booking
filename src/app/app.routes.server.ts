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
  // An apartment's own pages by their address below its own, each for the apartments with a page
  // there: two may share one.
  ...site.languages.flatMap(({ code, paths }) => {
    const below = new Map<string, { slug: string }[]>();
    for (const { slug, pages = [] } of site.apartments)
      for (const page of pages) {
        const path = paths[`${slug}/${page}`];
        below.set(path, [...(below.get(path) ?? []), { slug }]);
      }
    return [...below].map(([path, slugs]) => ({
      path: `${code}/${paths.apartments}/:slug/${path}`,
      renderMode: RenderMode.Prerender as const,
      getPrerenderParams: async () => slugs,
    }));
  }),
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
