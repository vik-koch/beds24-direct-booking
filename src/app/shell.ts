import { DOCUMENT, Location, ViewportScroller } from '@angular/common';
import { afterNextRender, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Meta, Title } from '@angular/platform-browser';
import {
  ActivatedRoute,
  ActivatedRouteSnapshot,
  NavigationEnd,
  Router,
  RouterOutlet,
} from '@angular/router';
import { filter } from 'rxjs';
import type { FreeWeeks } from '../beds24/weeks';
import { fonts } from '../content/generated/fonts';
import site from '../content/generated/site';
import { type SeasonName } from '../content/names';
import type { ContentPage, Language, Site, Texts } from '../content/schema';
import { Choice } from './choice';
import { Footer } from './footer';
import { Header } from './header';
import { Season, seasonState, starts } from './season';
import { structuredData, type About } from './structured-data';
import { address, fallback, indexed, LANGUAGE, TEXTS, type Page } from './texts';

const leaf = (route: ActivatedRouteSnapshot): ActivatedRouteSnapshot =>
  route.firstChild ? leaf(route.firstChild) : route;

const slugOf = (route: ActivatedRouteSnapshot): string | undefined => route.params['slug'];

export function heading(texts: Texts, route: ActivatedRouteSnapshot): string {
  const page: Page = route.data['page'];
  const name = site.apartments.find(({ slug }) => slug === slugOf(route))?.name;
  if (page === 'home') return texts.home.title;
  if (page === 'notFound') return texts.notFound.title;
  if (page === 'apartment') return name ?? '';
  if (page === 'book') return `${name}: ${texts.book.title}`;
  if (page === 'confirmation' || page === 'credits') return texts[page].title;
  return (route.data['content'] as ContentPage).title;
}

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, Header, Footer],
  template: `
    <a class="skip" href="#content" (click)="skip($event)">{{ texts.skip }}</a>
    @if (texts.notice; as notice) {
      <aside class="bg-oak px-4 py-1.5 text-center text-sm">
        {{ notice.text }}
        @if (notice.link; as link) {
          <a [href]="choice.link(link.href)">{{ link.text }}</a>
        }
      </aside>
    }
    <app-header [alternates]="alternates" [onHome]="home" [keepPlace]="!notFound" />
    <main id="content" class="grow outline-none"><router-outlet /></main>
    <app-footer />
  `,
  host: { class: 'flex min-h-svh flex-col' },
})
export class Shell {
  protected readonly texts = inject(TEXTS);
  protected readonly choice = inject(Choice);
  private readonly language = inject(LANGUAGE);
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  protected alternates: Record<string, string> = {};
  protected home = false;
  protected notFound = false;

  constructor() {
    const html = this.document.documentElement;
    html.lang = this.language.tag;
    // The other language's section anchors by this one's, which the script at the page's end
    // (index.html) resolves.
    const { anchors } = this.language;
    const others = site.languages.flatMap((one) =>
      Object.keys(anchors)
        .filter((key) => one.anchors[key] !== anchors[key])
        .map((key) => [one.anchors[key], anchors[key]]),
    );
    html.setAttribute('data-anchors', JSON.stringify(Object.fromEntries(others)));
    // Sets the season on the page, and on the server writes the script that chooses it.
    inject(Season);
    this.preloadFonts();
    // A jump from a link lands below the sticky header, with a little air, moved by the
    // target's scroll-margin as the browser's own jump is.
    inject(ViewportScroller).setOffset(() => {
      const header = this.document.querySelector<HTMLElement>('app-header')?.offsetHeight ?? 0;
      const target = this.document.getElementById(
        decodeURIComponent(this.document.location.hash.slice(1)),
      );
      const margin = target ? parseFloat(getComputedStyle(target).scrollMarginTop) : 0;
      return [0, header + 16 + margin];
    });
    afterNextRender(() => html.setAttribute('data-smooth', ''));
    this.describe();
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.describe());
    // A page may keep a choice in its address without a navigation, as the booking panel does;
    // the other language's link carries it too.
    inject(DestroyRef).onDestroy(this.location.onUrlChange(() => this.describe()));
  }

  // The fragment would be resolved against the base address, not the page's.
  // The main element takes the focus only from here: focusable all the time, it would take it
  // from every click on the page's text, and the browser would scroll to it.
  protected skip(event: Event) {
    event.preventDefault();
    const main = this.document.getElementById('content');
    main?.setAttribute('tabindex', '-1');
    main?.focus();
    main?.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true });
  }

  // Without this the font is only requested once the stylesheet is parsed, and the text is
  // painted in the fallback font until it arrives.
  private preloadFonts() {
    for (const href of fonts) {
      if (this.document.head.querySelector(`link[rel=preload][href="${href}"]`)) continue;
      const link = this.document.createElement('link');
      const attributes = { rel: 'preload', as: 'font', type: 'font/woff2', href, crossorigin: '' };
      for (const [name, value] of Object.entries(attributes)) link.setAttribute(name, value);
      this.document.head.appendChild(link);
    }
  }

  private describe() {
    const route = leaf(this.route.snapshot);
    const page: Page = route.data['page'];
    const slug = slugOf(route);
    this.home = page === 'home';
    this.notFound = page === 'notFound';
    // The address's season too: with a chosen week it names the week's season, for whoever the
    // link is sent to.
    const params = new URLSearchParams(this.location.path().split('#')[0].split('?')[1] ?? '');
    const query = params.size ? `?${params}` : '';
    this.alternates = Object.fromEntries(
      site.languages.map((l) => [l.code, address(l, page, slug) + query]),
    );
    const apartment = site.apartments.find((one) => one.slug === slug);
    // The season a shared link names, by itself or by its week, as the page opens at it.
    const season = seasonState(starts, query, null, new Date()).season;
    const about = this.about(route, page, slug, apartment, season);
    this.title.setTitle(about.title);
    const listed = indexed(page, slug);
    this.setMeta(about, listed);
    const head = this.document.head;
    head
      .querySelectorAll(
        'link[rel=alternate], link[rel=canonical], script[type="application/ld+json"]',
      )
      .forEach((element) => element.remove());
    if (this.notFound) return;
    for (const language of site.languages)
      this.link({ rel: 'alternate', hreflang: language.code, href: url(language, page, slug) });
    if (!listed) return;
    this.link({ rel: 'alternate', hreflang: 'x-default', href: site.url + fallback(page, slug) });
    this.link({ rel: 'canonical', href: about.url });
    const data = structuredData(
      page,
      this.language,
      about,
      season,
      apartment,
      route.data['listing'],
    );
    if (!data) return;
    const script = this.document.createElement('script');
    script.type = 'application/ld+json';
    // A text such as </script> in the content would end the element.
    script.textContent = JSON.stringify({ '@context': 'https://schema.org', ...data }).replaceAll(
      '<',
      '\\u003c',
    );
    head.appendChild(script);
  }

  private about(
    route: ActivatedRouteSnapshot,
    page: Page,
    slug: string | undefined,
    apartment: Site['apartments'][number] | undefined,
    season: SeasonName,
  ): About {
    const text = heading(this.texts, route);
    const code = this.language.code;
    const absolute = (urls: string[]) => urls.map((one) => site.url + one);
    const hero = absolute(site.seasons[season]!.hero.previews);
    return {
      title: page === 'home' ? `${site.name}: ${text}` : `${text} · ${site.name}`,
      description:
        page === 'apartment'
          ? (route.data['weeks'] as FreeWeeks | null)?.apartments.find((one) => one.slug === slug)
              ?.headline[code]
          : page === 'home' || page === 'credits'
            ? this.texts[page].description
            : (route.data['content'] as ContentPage | undefined)?.description,
      url: url(this.language, page, slug),
      images: apartment ? absolute(apartment.previews[season]!) : hero,
      hero,
      alt: apartment
        ? apartment.pictures.find((one) => !one.season || one.season === season)?.alt[code]
        : site.seasons[season]!.hero.alt[code],
    };
  }

  // Search engines index only a listed page; a missing one shows no link preview.
  private setMeta(about: About, listed: boolean) {
    const shown = !this.notFound;
    const set = (attribute: string, key: string, content?: string | false) =>
      content
        ? this.meta.updateTag({ [attribute]: key, content })
        : this.meta.removeTag(`${attribute}='${key}'`);
    set('name', 'robots', !listed && 'noindex');
    set('name', 'description', about.description);
    set('name', 'twitter:card', shown && 'summary_large_image');
    // Open Graph takes language_TERRITORY: it_IT for it.
    const { language, region } = new Intl.Locale(this.language.tag).maximize();
    const graph = {
      type: 'website',
      site_name: site.name,
      title: about.title,
      description: about.description,
      url: about.url,
      locale: `${language}_${region}`,
      image: about.images[0],
      'image:width': '1200',
      'image:height': '630',
      'image:alt': about.alt,
    };
    for (const [key, content] of Object.entries(graph))
      set('property', `og:${key}`, shown && content);
  }

  private link(attributes: Record<string, string>) {
    const element = this.document.createElement('link');
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    this.document.head.appendChild(element);
  }
}

const url = (language: Language, page: Page, slug?: string) =>
  site.url + address(language, page, slug);
