import type { Location } from '@angular/common';
import { InjectionToken } from '@angular/core';
import site from '../content/generated/site';
import type { SeasonName } from '../content/names';
import type { Language, Texts } from '../content/schema';

// Provided on a language's routes: the texts and the address parts of the page's language.
export const TEXTS = new InjectionToken<Texts>('texts');
export const LANGUAGE = new InjectionToken<Language>('language');

// A page of the application, or a content page by its key.
export type Page = 'home' | 'apartment' | 'notFound' | 'book' | 'confirmation' | 'credits' | string;

// A page below an apartment's, such as the booking step or one of its content pages, by its slug.
export function address({ code, paths }: Language, page: Page, slug?: string): string {
  if (!slug) return `/${code}${page === 'home' || page === 'notFound' ? '' : `/${paths[page]}`}`;
  const below = page === 'apartment' ? '' : `/${paths[page === 'book' ? page : `${slug}/${page}`]}`;
  return `/${code}/${paths.apartments}/${slug}${below}`;
}

// A page search engines may list: the home page, an apartment's, and a page the header, the
// footer or one of an apartment's folds links to. The booking step and the confirmation are not.
export const indexed = (page: Page, slug?: string): boolean =>
  slug
    ? page === 'apartment' ||
      !!site.apartments.find((one) => one.slug === slug)?.public.includes(page)
    : page === 'home' || [...site.header, ...site.footer].includes(page);

// Where a page leads a search engine whose visitor speaks none of the site's languages: the bare
// address, which chooses by the browser's, or else the first language's page.
export const fallback = (page: Page, slug?: string) =>
  page === 'home' ? '/' : address(site.languages[0], page, slug);

// Links to the pages a list in site.json names, such as the header's or the footer's.
export const pageLinks = (language: Language, pages: Page[]) =>
  pages.map((page) => ({ text: language.links[page], path: address(language, page) }));

// Changes the address's query in place, keeping its fragment and the history entry's state.
export function replaceQuery(location: Location, change: (params: URLSearchParams) => void) {
  const [rest, hash] = location.path(true).split('#');
  const [path, query = ''] = rest.split('?');
  const params = new URLSearchParams(query);
  const before = params.toString();
  change(params);
  if (params.toString() === before) return;
  const fragment = hash === undefined ? '' : `#${hash}`;
  location.replaceState(
    `${path}${params.size ? `?${params}` : ''}${fragment}`,
    '',
    location.getState(),
  );
}

export const addDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 864e5).toISOString().slice(0, 10);

// A day of the calendar as YYYY-MM-DD: not 2027-02-00, which Date.parse turns into NaN, nor
// 2027-02-30, which some engines roll over into March.
export const isDay = (text: string) =>
  /^\d{4}-\d\d-\d\d$/.test(text) && !Number.isNaN(Date.parse(text)) && addDays(text, 0) === text;

// A season's name with its years; a site with one season has no dated seasons, so its name stands
// alone.
export const dated = (texts: Texts, { name, years }: { name: SeasonName; years: string | null }) =>
  years ? `${texts.seasons[name]} ${years}` : texts.seasons[name]!;

// Puts values into a text's {placeholders}.
export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

// A count and its noun, by the language's plural rules.
export function plural(tag: string) {
  const rules = new Intl.PluralRules(tag);
  return (forms: { one: string; other: string }, count: number) =>
    fill(rules.select(count) === 'one' ? forms.one : forms.other, { count });
}

// The same on one line.
export function count(tag: string) {
  const counted = plural(tag);
  return (forms: { one: string; other: string }, count: number) =>
    counted(forms, count).replaceAll(' ', '\u00a0');
}

// A week from its first day to its last, which may break only after the dash. Not formatRange:
// across the turn of the year it adds both years.
export const formatStay = (
  dates: Intl.DateTimeFormat,
  { arrival, departure }: { arrival: string; departure: string },
) =>
  [arrival, departure]
    .map((day) => dates.format(new Date(day)).replaceAll(' ', '\u00a0'))
    .join('\u00a0– ');

// Whole amounts without cents, as the prices are; any other amount with both digits.
export function formatMoney(tag: string, currency: string, amount: number) {
  const digits = Number.isInteger(amount) ? 0 : 2;
  return new Intl.NumberFormat(tag, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}
