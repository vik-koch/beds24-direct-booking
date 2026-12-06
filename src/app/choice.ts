import { DOCUMENT, isPlatformBrowser, Location } from '@angular/common';
import {
  afterNextRender,
  computed,
  inject,
  Injectable,
  Injector,
  PLATFORM_ID,
  REQUEST,
  signal,
} from '@angular/core';
import type { Tax } from '../beds24/client';
import type { Capacity, FreeWeeks } from '../beds24/weeks';
import site from '../content/generated/site';
import type { Texts } from '../content/schema';
import { Season } from './season';
import { count, fill, isDay, plural, replaceQuery } from './texts';

// A child's age, null until it is chosen.
export type Age = number | null;
export interface Group {
  adults: number;
  ages: Age[];
}

const usualAdults = 2;

// The group an address's query names: one adult at least, two adults if none, and each child's
// age from 0 to 17 as `child`, empty until chosen.
export function groupOf(query: URLSearchParams): Group {
  const adults = Math.floor(Number(query.get('adults') ?? usualAdults)) || 0;
  return {
    adults: Math.max(adults, 1),
    ages: query.getAll('child').map((value) => {
      const age = Number(value);
      return value && Number.isInteger(age) && age >= 0 && age <= 17 ? age : null;
    }),
  };
}

// A child younger than the deployment's age, who is no guest of an apartment's and pays no tax.
// A child without an age counts until it has one.
export const isBaby = (age: Age) => age !== null && age < (site.babies?.under ?? 0);
export const babiesOf = (ages: Age[]) => ages.filter(isBaby).length;
const apartmentOf = (slug: string) => site.apartments.find((one) => one.slug === slug);
// The babies an apartment takes, beside its guests or among them where it counts them.
export const babiesIn = (slug: string) =>
  site.babies ? (apartmentOf(slug)?.babies ?? site.babies.most) : 0;
// Everyone but the babies, who pay no tax and are named apart.
export const olderOf = ({ adults, ages }: Group) => adults + ages.length - babiesOf(ages);
// The guests an apartment counts towards its total.
export const guestsOf = (slug: string, group: Group) =>
  apartmentOf(slug)?.countsBabies ? group.adults + group.ages.length : olderOf(group);

export type View = 'list' | 'calendar';
const viewIn = (cookies: string): View =>
  /(^|;\s*)view=calendar(;|$)/.test(cookies) ? 'calendar' : 'list';

// The most an apartment of these takes: its total, and the babies it takes beside it.
export const mostOf = (rooms: Record<string, Capacity>) =>
  Math.max(
    ...Object.entries(rooms).map(
      ([slug, room]) => room.maxPeople + (apartmentOf(slug)?.countsBabies ? 0 : babiesIn(slug)),
    ),
  );

// A room takes any group up to its total, and no more babies than it takes.
export const fits = (room: Capacity, slug: string, group: Group) =>
  guestsOf(slug, group) <= room.maxPeople && babiesOf(group.ages) <= babiesIn(slug);

// Why a room cannot take the group, in the texts' words, or null if it takes it.
export function tooSmall(texts: Texts, tag: string, room: Capacity, slug: string, group: Group) {
  const counted = count(tag);
  const { guests, tooSmall } = texts.weeks;
  const all = guestsOf(slug, group);
  if (all > room.maxPeople) return fill(tooSmall.guests, { guests: counted(guests, all) });
  const most = babiesIn(slug);
  if (babiesOf(group.ages) <= most) return null;
  // A sentence, so its spaces may break, unlike a count's.
  return most ? plural(tag)(tooSmall.babies, most) : tooSmall.baby;
}

// The group as a room may take it once its unset ages are chosen: each a baby while the room
// takes more of them.
export const atBest = (slug: string, { adults, ages }: Group): Group => {
  let spare = babiesIn(slug) - babiesOf(ages);
  return { adults, ages: ages.map((age) => age ?? (spare-- > 0 ? 0 : null)) };
};

// Those who pay the tourist tax: the adults, and the children but babies where a room counts them
// as adults.
export const taxed = (room: Capacity, group: Group) =>
  room.asksChildren ? group.adults : olderOf(group);

export const taxFor = (tax: Tax, count: number) =>
  Math.round(tax.amount * count * (tax.per === 'night' ? 7 : 1) * 100) / 100;

// The season of a link's week: a day of the calendar within one of the seasons. The site writes
// only weeks it offered; a link edited by hand must not break the page, and how it shows is not
// defined (working agreements, What the site supports).
export function seasonOf({ seasons }: FreeWeeks, arrival: string) {
  if (!isDay(arrival)) return undefined;
  return seasons.find(({ start, end }) => arrival >= start && arrival <= end);
}

// A chosen week, with the home page's address and its apartment's page.
interface ChosenWeek {
  home: string;
  page: string;
  slug: string;
  arrival: string;
}

// The visitor's choice, made once for every apartment and page: the group, the booking panel's
// view and a chosen week. The address carries the group where it differs from two adults without
// children, so a reload and a shared link keep it. link() adds the group to a site link, and the
// week to the home page's and its apartment's; params() is the group alone. Only a page that
// knows the rooms holds the group to what one of them takes. The view is the visitor's own and
// lives in a cookie, which the server reads to render it (ADR 13).
@Injectable({ providedIn: 'root' })
export class Choice {
  private readonly location = inject(Location);
  private readonly injector = inject(Injector);
  private readonly season = inject(Season);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly document = inject(DOCUMENT);
  private readonly rooms = signal<Record<string, Capacity>>({});
  readonly adults = signal(usualAdults);
  readonly ages = signal<Age[]>([]);
  readonly group = computed(() => ({ adults: this.adults(), ages: this.ages() }));
  // The largest room's total in adults, and beside them as many children as one apartment takes
  // in all.
  readonly maxAdults = computed(() =>
    Math.max(1, ...Object.values(this.rooms()).map((room) => room.maxPeople)),
  );
  readonly maxChildren = computed(() => mostOf(this.rooms()) - this.adults());
  readonly week = signal<ChosenWeek | null>(null);
  readonly view = signal(
    viewIn((this.browser ? this.document.cookie : inject(REQUEST)?.headers.get('cookie')) ?? ''),
  );
  readonly params = computed(() => {
    const params: Record<string, string | string[]> = {};
    if (this.adults() !== usualAdults) params['adults'] = String(this.adults());
    if (this.ages().length) params['child'] = this.ages().map((age) => String(age ?? ''));
    return params;
  });

  constructor() {
    this.read();
    // A page the browser restores from its back/forward cache missed a choice made since.
    if (this.browser)
      this.document.defaultView!.addEventListener('pageshow', (event) => {
        if (event.persisted) this.view.set(viewIn(this.document.cookie));
      });
    // Back or Forward to an entry of this page, such as a section's fragment, restores its
    // address and with it the choice it had.
    this.location.subscribe(({ url }) => {
      this.read(url);
      if (Object.keys(this.rooms()).length) this.set(this.adults(), this.ages());
    });
  }

  // An address of the site with the choice, beside its own query and before its fragment; any
  // other address as it is.
  link(href: string) {
    if (!href.startsWith('/') || href.startsWith('//')) return href;
    const url = new URL(href, 'https://site');
    // The browser scrolls to a fragment of this page without a load only where the query is the
    // address's own, in its order; the address already holds the choice. A link's own query, such
    // as a notice's season, is a destination of its own.
    const here = this.location.path();
    if (url.hash && !url.search && url.pathname === here.split('?')[0]) return `${here}${url.hash}`;
    // Guests left at the usual two adults are not carried, and a link's own may be stale.
    this.put(url.searchParams);
    const week = this.week();
    if (week && url.pathname === week.home) url.searchParams.set('apartment', week.slug);
    if (week && [week.home, week.page].includes(url.pathname))
      url.searchParams.set('arrival', week.arrival);
    this.season.mark(url.searchParams);
    return `${url.pathname}${url.search}${url.hash}`;
  }

  // Writes the group into a query in place of the one it names, where they differ.
  put(query: URLSearchParams) {
    for (const name of ['adults', 'child']) {
      const values = [this.params()[name] ?? []].flat();
      if (JSON.stringify(query.getAll(name)) === JSON.stringify(values)) continue;
      query.delete(name);
      for (const value of values) query.append(name, value);
    }
  }

  // Holds the choice to the rooms, and the address to the choice once the page is shown.
  limit(rooms: Record<string, Capacity>) {
    this.rooms.set(rooms);
    this.set(this.adults(), this.ages());
    afterNextRender(() => this.keep(), { injector: this.injector });
  }

  set(adults: number, ages: Age[]) {
    this.adults.set(Math.min(adults, this.maxAdults()));
    this.ages.set(ages.slice(0, this.maxChildren()));
    if (this.browser) this.keep();
  }

  // As many children as asked for: those named keep their ages, a new one has none yet.
  count(children: number) {
    const ages = this.ages();
    this.set(
      this.adults(),
      Array.from({ length: children }, (_, i) => ages[i] ?? null),
    );
  }

  age(index: number, age: Age) {
    this.set(
      this.adults(),
      this.ages().map((one, i) => (i === index ? age : one)),
    );
  }

  // The list is the default and needs nothing stored; the calendar is kept for 30 days, as the
  // season is.
  show(view: View) {
    this.view.set(view);
    const days = view === 'calendar' ? 30 : 0;
    this.document.cookie = `view=${view}; Path=/; SameSite=Lax; Max-Age=${days * 86400}`;
  }

  private read(url = this.location.path()) {
    const { adults, ages } = groupOf(this.query(url));
    this.adults.set(adults);
    this.ages.set(ages);
  }

  query(url = this.location.path()) {
    return new URLSearchParams(url.split('#')[0].split('?')[1] ?? '');
  }

  private keep() {
    replaceQuery(this.location, (params) => this.put(params));
  }
}
