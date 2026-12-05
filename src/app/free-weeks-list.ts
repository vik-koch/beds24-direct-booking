import { Grid, GridCell, GridRow } from '@angular/aria/grid';
import { isPlatformBrowser, Location } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  InjectionToken,
  Injector,
  input,
  OnInit,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArrowLeft,
  lucideArrowRight,
  lucideChevronDown,
  lucideChevronLeft,
  lucideChevronRight,
  lucideChevronUp,
  lucideInfo,
} from '@ng-icons/lucide';
import type { FreeWeeks } from '../beds24/weeks';
import site from '../content/generated/site';
import type { SeasonName } from '../content/names';
import { BookingBar, type BarLine } from './booking-bar';
import { babiesIn, Choice, mostBabies, seasonOf, tooSmall } from './choice';
import { GuestCounts } from './guest-counts';
import { otherSeason, Season } from './season';
import { swapper } from './swap';
import {
  addDays,
  address,
  dated,
  fill,
  formatMoney,
  formatStay,
  LANGUAGE,
  plural,
  replaceQuery,
  TEXTS,
} from './texts';

type SeasonWeeks = FreeWeeks['seasons'][number];
type Side = 'earlier' | 'later';
interface Week {
  season: SeasonName;
  apartment: number;
  arrival: string;
}

// In the root injector, so the chosen week and the phone's tab outlive a change of language,
// which replaces the page's components.
const chosenWeek = new InjectionToken('chosen week', {
  providedIn: 'root',
  factory: () => signal<Week | null>(null),
});
const shownTab = new InjectionToken('shown tab', { providedIn: 'root', factory: () => signal(0) });
// The sides of a season's main weeks the visitor has opened, such as summer-earlier.
const openedSides = new InjectionToken('opened sides', {
  providedIn: 'root',
  factory: () => signal(new Set<string>()),
});
// The last week the address named, whose row stays once it is booked and cleared, also after a
// change of language.
const linkedWeek = new InjectionToken('linked week', {
  providedIn: 'root',
  factory: () => signal<Week | null>(null),
});

// Both seasons' rows are in the page and the page's season attribute shows one, as with the
// hero photos, so the first paint needs no script. A change of season slides the rows when it
// comes from the list's own button and cross-fades them when it comes from the header.
@Component({
  selector: 'app-free-weeks',
  imports: [NgIcon, Grid, GridRow, GridCell, GuestCounts, BookingBar],
  providers: [
    provideIcons({
      lucideArrowLeft,
      lucideArrowRight,
      lucideChevronDown,
      lucideChevronLeft,
      lucideChevronRight,
      lucideChevronUp,
      lucideInfo,
    }),
  ],
  template: `
    <div class="weeks-head">
      <!-- The seasons' names, and the button's labels, lie over each other: the heading and the
           button keep the size of the longer one, so nothing below moves on a change. -->
      <h2 class="headline" tabindex="-1">
        {{ texts.weeks.title }}&ngsp;
        @if (weeks()?.seasons?.[0]?.years) {
          <span class="weeks-season stack">
            @for (season of weeks()!.seasons; track season.name) {
              <span [attr.data-for]="season.name">{{ dated(texts, season) }}</span>
            }
          </span>
        }
      </h2>
      @if (weeks()?.seasons?.length === 2) {
        <!-- One button whose label follows the season, so that it keeps the focus. -->
        <button type="button" class="other-season stack" (click)="slide()">
          @for (season of weeks()!.seasons; track season.name) {
            <span [attr.data-for]="season.name">
              @if ($first) {
                {{ fill(texts.weeks.next, { season: dated(texts, other(season.name)) }) }}
                <ng-icon name="lucideArrowRight" aria-hidden="true" />
              } @else {
                <ng-icon name="lucideArrowLeft" aria-hidden="true" />
                {{ fill(texts.weeks.current, { season: dated(texts, other(season.name)) }) }}
              }
            </span>
          }
        </button>
      }
      @if (weeks()) {
        <app-guest-counts class="guest-bar" />
      }
      <p class="sr-only" aria-live="polite">{{ announced() }}</p>
    </div>
    @if (weeks(); as weeks) {
      <!-- The booking bar keeps to this part, so it never covers the heading. -->
      <div class="weeks-list">
        <!-- A CSS grid with the roles of a keyboard grid: both seasons' rows lie in one place,
           so one can slide over the other below a header row that stays. The cells that are
           not shown, the other season's and on a phone the other apartments', are disabled,
           so the arrows pass them by. -->
        <div class="sheet">
          <div
            class="weeks-grid"
            ngGrid
            enableSelection
            selectionMode="explicit"
            [softDisabled]="false"
            rowWrap="nowrap"
            colWrap="nowrap"
            [attr.aria-label]="texts.weeks.title"
            [style.--columns]="weeks.apartments.length + 1"
          >
            <div class="weeks-row weeks-columns" role="row" aria-rowindex="1">
              <span role="columnheader" aria-colindex="1">{{ texts.weeks.week }}</span>
              @for (apartment of weeks.apartments; track apartment.slug) {
                @let small = smalls()[$index];
                <span
                  role="columnheader"
                  [attr.aria-colindex]="$index + 2"
                  [attr.aria-label]="
                    apartment.name +
                    ' · ' +
                    (small ?? guests(apartment) + ' · ' + size(apartment, 'spoken'))
                  "
                  [class.elsewhere]="$index !== tab()"
                >
                  <!-- On a phone, buttons to the apartments before and after the shown one, as a
                       table's header holds its sorting buttons. Their keys stay theirs: the grid
                       would take Enter and Space for its cells. -->
                  @if (weeks.apartments.length > 1) {
                    @for (step of [-1, 1]; track step) {
                      <button
                        type="button"
                        class="icon-button turn"
                        [attr.data-step]="step"
                        [attr.aria-label]="texts.weeks.apartment + ' ' + beside(step).name"
                        (click)="turn(step)"
                        (keydown)="$event.stopPropagation()"
                      >
                        <ng-icon
                          [name]="step < 0 ? 'lucideChevronLeft' : 'lucideChevronRight'"
                          aria-hidden="true"
                        />
                      </button>
                    }
                  }
                  <span class="weeks-name">{{ apartment.name }}</span>
                  <!-- The facts and why the apartment is too small lie over each other, with its
                       longest reasons unseen, so a change of guests does not move the rows. -->
                  <small class="stack">
                    <span [class.invisible]="small">
                      {{ guests(apartment) }} · {{ size(apartment, 'shown') }}
                    </span>
                    @for (reason of [small].concat(reasons()[$index]); track $index) {
                      @if (reason) {
                        <span class="small-note" [class.invisible]="!$first">
                          <ng-icon name="lucideInfo" aria-hidden="true" />{{ reason }}
                        </span>
                      }
                    }
                  </small>
                </span>
              }
            </div>
            <div #panels class="weeks-bodies">
              @for (season of weeks.seasons; track season.name) {
                <div class="weeks-body" [attr.data-for]="season.name">
                  @if (season.state === 'open') {
                    @let list = months(season);
                    @if (list.earlier.length) {
                      <div class="weeks-row weeks-more" role="row" aria-rowindex="2">
                        <span role="gridcell">
                          <button
                            type="button"
                            class="text-button"
                            (click)="open(season.name, 'earlier', list.earlier)"
                            (keydown)="$event.stopPropagation()"
                          >
                            @let label = more(list.earlier);
                            {{ label.head }}
                            <span class="glue"
                              >{{ label.last }}<ng-icon name="lucideChevronUp" aria-hidden="true"
                            /></span>
                          </button>
                        </span>
                      </div>
                    }
                    @for (month of list.months; track month.key) {
                      <div class="weeks-month" role="rowgroup">
                        <span class="weeks-month-name" aria-hidden="true">{{ month.name }}</span>
                        @for (week of month.weeks; track week.arrival) {
                          <div class="weeks-row" ngGridRow [rowIndex]="week.line + list.offset">
                            @let span = days(week);
                            <span
                              role="rowheader"
                              aria-colindex="1"
                              [attr.aria-label]="stay(week, spoken)"
                              ><span class="weekday">{{ span[0].weekday }}</span
                              >{{ span[0].date }} –
                              <span class="weekday">{{ span[1].weekday }}</span>{{
                                span[1].date
                              }}</span
                            >
                            @for (price of week.prices; track $index) {
                              @let free = price !== null && !smalls()[$index];
                              <!-- A booked cell, or one too small for the guests, can be
                                   reached but not chosen: Enter, Space or a click on it would
                                   clear the chosen week. A chosen one, as a link's week, counts
                                   as selectable only so the grid marks it selected. -->
                              @let chosen = isChosen(season.name, $index, week.arrival);
                              <span
                                ngGridCell
                                role="gridcell"
                                [class]="free ? 'stay' : 'booked'"
                                [class.elsewhere]="$index !== tab()"
                                [class.chosen]="chosen"
                                [colIndex]="$index + 2"
                                [disabled]="!shown(season.name, $index)"
                                [selectable]="free || chosen"
                                [selected]="chosen"
                                (selectedChange)="select($event, season.name, $index, week.arrival)"
                                [attr.data-pick]="$index + '-' + week.row"
                                (click)="guard($event, free)"
                                (keydown.enter)="!free && $event.stopPropagation()"
                                (keydown.space)="!free && hold($event)"
                                (keydown.pageup)="byMonth($event, -1)"
                                (keydown.pagedown)="byMonth($event, 1)"
                              >
                                @if (free) {
                                  <span class="price">{{ money(price!) }}</span>
                                } @else {
                                  <span class="taken">{{
                                    price === null ? texts.weeks.taken : money(price)
                                  }}</span>
                                }
                              </span>
                            }
                          </div>
                        }
                      </div>
                    }
                    @if (list.later.length) {
                      <div
                        class="weeks-row weeks-more"
                        role="row"
                        [attr.aria-rowindex]="list.offset + list.count"
                      >
                        <span role="gridcell">
                          <button
                            type="button"
                            class="text-button"
                            (click)="open(season.name, 'later', list.later)"
                            (keydown)="$event.stopPropagation()"
                          >
                            @let label = more(list.later);
                            {{ label.head }}
                            <span class="glue"
                              >{{ label.last }}<ng-icon name="lucideChevronDown" aria-hidden="true"
                            /></span>
                          </button>
                        </span>
                      </div>
                    }
                  } @else {
                    <div class="weeks-month" role="rowgroup">
                      <div class="weeks-row" role="row">
                        <span class="weeks-empty" role="gridcell">
                          {{ fill(texts.weeks[season.state], { season: dated(texts, season) }) }}
                        </span>
                      </div>
                    </div>
                  }
                </div>
              }
            </div>
          </div>
        </div>
        <p class="weeks-note">{{ note }}</p>
        <!-- One week at a time, in either season. The bar belongs to its season and is hidden
             while the other one is shown, so a change of season does not rebuild it. -->
        @if (bar().length) {
          <app-booking-bar class="pick" [lines]="bar()" [shown]="true" (cleared)="clear($event)" />
        }
      </div>
    } @else {
      <p class="text-ink-soft mt-6">{{ texts.weeks.unavailable }}</p>
    }
  `,
  host: { class: 'weeks' },
})
export class FreeWeeksList implements OnInit {
  readonly weeks = input.required<FreeWeeks | null>();

  protected readonly texts = inject(TEXTS);
  private readonly language = inject(LANGUAGE);
  private readonly season = inject(Season);
  protected readonly fill = fill;
  protected readonly dated = dated;
  // On a phone the list shows one apartment, which its header's buttons change.
  protected readonly tab = inject(shownTab);
  protected readonly chosen = inject(chosenWeek);
  private readonly linked = inject(linkedWeek);
  private readonly opened = inject(openedSides);
  private readonly choice = inject(Choice);
  private readonly location = inject(Location);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  // Per apartment, why it cannot take the chosen guests, or null if it can.
  protected readonly smalls = computed(() => {
    const weeks = this.weeks();
    return (weeks?.apartments ?? []).map(({ slug }) =>
      tooSmall(this.texts, this.language.tag, weeks!.capacities[slug], slug, this.choice.group()),
    );
  });
  // Per apartment, its longest reasons to be too small: for the most guests the counts offer, as
  // many as the largest apartment takes and older children in place of its babies, and for one
  // baby more than it takes.
  protected readonly reasons = computed(() => {
    const weeks = this.weeks();
    const rooms = weeks ? Object.values(weeks.capacities) : [];
    const adults = Math.max(...rooms.map(({ maxPeople }) => maxPeople)) + mostBabies;
    return (weeks?.apartments ?? []).map(({ slug }) =>
      [
        { adults, ages: [] },
        { adults: 1, ages: Array(babiesIn(slug) + 1).fill(0) },
      ].map((group) =>
        tooSmall(this.texts, this.language.tag, weeks!.capacities[slug], slug, group),
      ),
    );
  });
  // Why the chosen week cannot be booked, if it cannot.
  protected readonly blocked = computed(() => {
    const pick = this.chosen();
    if (!pick) return null;
    if (this.weekOf(pick).price === null) return this.texts.weeks.gone;
    return this.smalls()[pick.apartment] ? this.texts.weeks.small : null;
  });
  protected readonly bar = computed((): BarLine[] => {
    const pick = this.chosen();
    if (!pick) return [];
    const week = this.weekOf(pick);
    const blocked = this.blocked();
    return [
      {
        season: pick.season,
        name: this.weeks()!.apartments[pick.apartment].name,
        before: '',
        amount: blocked ?? this.money(week.price!),
        after: '',
        detail: this.stay(week),
        link: blocked ? null : this.link(pick),
        label: this.texts.panel.bar.book,
        chosen: true,
        blocked: !!blocked,
      },
    ];
  });
  protected readonly announced = signal('');
  // From 48rem up every apartment has its column; below, only the shown apartment's.
  private readonly wide = signal(true);
  private readonly panels = viewChild<ElementRef<HTMLElement>>('panels');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  private readonly dates = new Intl.DateTimeFormat(this.language.tag, {
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
    timeZone: 'UTC',
  });
  protected readonly spoken = new Intl.DateTimeFormat(this.language.tag, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  private readonly monthName = new Intl.DateTimeFormat(this.language.tag, {
    month: 'long',
    timeZone: 'UTC',
  });
  private readonly monthYear = new Intl.DateTimeFormat(this.language.tag, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  private readonly list = new Intl.ListFormat(this.language.tag);
  private readonly plural = plural(this.language.tag);
  // Set by the list's button: the next season comes from the right, the current from the left.
  private direction: 1 | -1 | 0 = 0;
  private readonly swap = swapper();

  constructor() {
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(this.season.watch((name) => this.move(name)));
    // Back or Forward to an entry of this page, such as a section's fragment, restores its week.
    const back = this.location.subscribe(({ url }) => this.read(url));
    destroyRef.onDestroy(() => back.unsubscribe());
    effect(() => this.keep(this.chosen()));
    afterNextRender(() => {
      const query = matchMedia('(min-width: 48rem)');
      // A narrow screen shows only the tab's apartment, so it shows the chosen week's.
      const update = () => {
        const pick = this.chosen();
        if (!query.matches && pick) this.tab.set(pick.apartment);
        this.wide.set(query.matches);
      };
      update();
      query.addEventListener('change', update);
      const host = this.host.nativeElement;
      // Before the grid's own handler, which would make the cell Tab reached the active one.
      host.addEventListener('focusin', this.enter, { capture: true });
      destroyRef.onDestroy(() => {
        query.removeEventListener('change', update);
        host.removeEventListener('focusin', this.enter, { capture: true });
      });
    });
  }

  // The address's week, if it arrives in one of the seasons: also one that is no longer free or
  // too small for the guests, which stays chosen as blocked. On a phone its apartment is
  // shown.
  ngOnInit() {
    this.read();
  }

  private read(url?: string) {
    const query = this.choice.query(url);
    const weeks = this.weeks();
    const apartment =
      weeks?.apartments.findIndex(({ slug }) => slug === query.get('apartment')) ?? -1;
    const arrival = query.get('arrival') ?? '';
    const season = weeks && apartment >= 0 ? seasonOf(weeks, arrival) : undefined;
    const pick = season && apartment >= 0 ? { season: season.name, apartment, arrival } : null;
    this.chosen.set(pick);
    if (pick) {
      this.linked.set(pick);
      this.tab.set(pick.apartment);
    }
  }

  // The chosen week's row, if the list still has it, its days, and its price while it is free.
  private weekOf({ season, apartment, arrival }: Week) {
    const { weeks } = this.weeks()!.seasons.find(({ name }) => name === season)!;
    const row = weeks.findIndex((week) => week.arrival === arrival);
    return {
      row,
      arrival,
      departure: addDays(arrival, 7),
      price: weeks[row]?.prices[apartment] ?? null,
    };
  }

  // The address keeps the chosen week, with a season only once the visitor has switched away from
  // the week's, and the links to the home page and the week's apartment carry it.
  private keep(pick: Week | null) {
    const { slug } = (pick && this.weeks()?.apartments[pick.apartment]) || {};
    this.choice.week.set(
      pick && slug
        ? {
            home: address(this.language, 'home'),
            page: address(this.language, 'apartment', slug),
            slug,
            arrival: pick.arrival,
          }
        : null,
    );
    // Without the weeks, while Beds24 cannot be reached, the address keeps its week.
    if (!this.browser || !this.weeks()) return;
    replaceQuery(this.location, (params) => {
      if (pick && slug) {
        params.set('apartment', slug);
        params.set('arrival', pick.arrival);
        this.season.mark(params);
      } else if (params.has('apartment'))
        ['apartment', 'arrival', 'season'].forEach((name) => params.delete(name));
    });
  }

  // The weeks by the month they arrive in, from the first in which an apartment is free or the
  // address's week; a week keeps its row in the season, its line in the grid counts from the
  // first shown. The year is named where the list starts and where a new one begins. Where the
  // season names its main weeks, the weeks before and after them are left out until the visitor
  // opens that side, unless no main week is free or the side holds the chosen or linked week.
  protected months(season: SeasonWeeks) {
    type Row = SeasonWeeks['weeks'][number] & { row: number };
    const months: { key: string; name: string; weeks: (Row & { line: number })[] }[] = [];
    const picks = [this.chosen(), this.linked()].filter((pick) => pick?.season === season.name);
    const first = season.weeks.findIndex(
      ({ arrival, prices }) =>
        prices.some((price) => price !== null) || picks.some((pick) => pick!.arrival === arrival),
    );
    const rows: Row[] = season.weeks.map((week, row) => ({ ...week, row })).slice(first);
    const main = site.seasons[season.name]?.main;
    // The main weeks' first and last day in this season's years; without them every week.
    const on = (day: string) =>
      `${+season.start.slice(0, 4) + +(day < season.start.slice(5))}-${day}`;
    const [from, to] = main ? [on(main.from), on(main.to)] : ['', '9'];
    const inMain = rows.filter(({ arrival }) => arrival >= from && arrival <= to);
    const all = !inMain.some(({ prices }) => prices.some((price) => price !== null));
    const side = (name: Side, list: Row[]) =>
      all ||
      this.opened().has(`${season.name}-${name}`) ||
      list.some(({ arrival }) => picks.some((pick) => pick!.arrival === arrival))
        ? []
        : list;
    const earlier = side(
      'earlier',
      rows.filter(({ arrival }) => arrival < from),
    );
    const later = side(
      'later',
      rows.filter(({ arrival }) => arrival > to),
    );
    const shown = rows.filter((week) => !earlier.includes(week) && !later.includes(week));
    shown.forEach((week, line) => {
      const key = week.arrival.slice(0, 7);
      if (months.at(-1)?.key !== key) {
        const date = new Date(week.arrival);
        const format = !months.length || date.getUTCMonth() === 0 ? this.monthYear : this.monthName;
        months.push({ key, name: format.format(date), weeks: [] });
      }
      months.at(-1)!.weeks.push({ ...week, line });
    });
    // The header is the grid's first row, the earlier side's button the second.
    return { months, earlier, later, offset: earlier.length ? 3 : 2, count: shown.length };
  }

  // A side's button names the months it shows. Its last word goes with the icon, so that the icon
  // never starts a line by itself.
  protected more(weeks: { arrival: string }[]) {
    const names = new Set(weeks.map(({ arrival }) => this.monthName.format(new Date(arrival))));
    const label = fill(this.texts.weeks.more, { months: this.list.format(names) });
    const space = label.lastIndexOf(' ') + 1;
    return { head: label.slice(0, space), last: label.slice(space) };
  }

  // The focus goes to the first week the button shows, in the column that is shown or the first.
  // The button's row goes, and from a removed element the grid would return the focus to its
  // active cell, scrolling to it: first it moves to the grid's tab stop in place. The card grows
  // as on a change of season, the new weeks fade in and the weeks below them move down.
  protected open(season: SeasonName, side: Side, weeks: { arrival: string }[]) {
    const box = this.panels()!.nativeElement;
    const children = () => [...box.querySelectorAll<HTMLElement>(`[data-for=${season}] > *`)];
    const old = children();
    const top = (one: HTMLElement) =>
      one.getBoundingClientRect().top - box.getBoundingClientRect().top;
    const [height, before] = [box.offsetHeight, top(old.at(-1)!)];
    this.revealing = true;
    box.querySelector<HTMLElement>('[data-pick][tabindex="0"]')?.focus({ preventScroll: true });
    this.opened.update((sides) => new Set(sides).add(`${season}-${side}`));
    const pick = { season, apartment: this.wide() ? 0 : this.tab(), arrival: weeks[0].arrival };
    afterNextRender(
      {
        read: () => {
          this.cell(pick)?.focus();
          this.revealing = false;
          if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
          const timing = { duration: 450, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' };
          box.animate({ height: [`${height}px`, `${box.offsetHeight}px`] }, timing);
          const shift = before - top(old.at(-1)!);
          for (const one of children())
            if (!old.includes(one)) one.animate({ opacity: [0, 1] }, timing);
            else if (side === 'earlier') one.animate({ translate: [`0 ${shift}px`, '0'] }, timing);
        },
      },
      { injector: this.injector },
    );
  }
  // While a button shows its weeks, the focus goes where it sends it.
  private revealing = false;

  protected get note() {
    const { tax } = this.weeks()!;
    const { note, tax: taxes } = this.texts.weeks;
    return tax ? `${note} ${fill(taxes[tax.per], { amount: this.money(tax.amount) })}` : note;
  }

  protected other(name: SeasonName) {
    return otherSeason(this.weeks()!.seasons, name);
  }

  protected guests({ guests }: FreeWeeks['apartments'][number]) {
    return this.plural(this.texts.apartment.guests, guests);
  }

  // A screen reader reads the unit's sign as it is written, "m superscript 2".
  protected size({ size }: FreeWeeks['apartments'][number], form: 'shown' | 'spoken') {
    return fill(this.texts.weeks.size[form], {
      size: new Intl.NumberFormat(this.language.tag).format(size),
    });
  }

  // A row's two days, each with its weekday apart, which the narrowest screens leave out.
  protected days({ arrival, departure }: { arrival: string; departure: string }) {
    return [arrival, departure].map((day) => {
      const parts = this.dates.formatToParts(new Date(day));
      const end = parts.findIndex(({ type }) => type === 'weekday') + 2;
      const text = (from: number, to?: number) =>
        parts
          .slice(from, to)
          .map(({ value }) => value)
          .join('');
      return { weekday: text(0, end), date: text(end) };
    });
  }

  protected stay(week: { arrival: string; departure: string }, dates = this.dates) {
    return formatStay(dates, week);
  }

  protected money(amount: number) {
    return formatMoney(this.language.tag, this.weeks()!.currency, amount);
  }

  protected link(pick: Week) {
    const { slug } = this.weeks()!.apartments[pick.apartment];
    return this.choice.link(`${address(this.language, 'apartment', slug)}?arrival=${pick.arrival}`);
  }

  protected isChosen(season: SeasonName, apartment: number, arrival: string) {
    const pick = this.chosen();
    return pick?.season === season && pick.apartment === apartment && pick.arrival === arrival;
  }

  // The grid chooses and clears: a click, Enter or Space on a week, again on the chosen one.
  protected select(selected: boolean, season: SeasonName, apartment: number, arrival: string) {
    if (selected) this.chosen.set({ season, apartment, arrival });
    else if (this.isChosen(season, apartment, arrival)) this.chosen.set(null);
  }

  protected shown(season: SeasonName, apartment: number) {
    return season === this.season.current() && (this.wide() || apartment === this.tab());
  }

  // A pointer chooses only on the price, which alone shows the pointer. A click without one
  // (detail 0), as assistive technology sends it to the focused cell, chooses from anywhere.
  protected guard(event: MouseEvent, free: boolean) {
    if (!free || (event.detail > 0 && !(event.target as Element).closest('.price')))
      event.stopPropagation();
  }

  protected hold(event: Event) {
    event.stopPropagation();
    event.preventDefault();
  }

  // Page Up and Page Down: the same apartment's week in the month before or after, at the same
  // place in it as far as that month reaches.
  protected byMonth(event: Event, by: -1 | 1) {
    const cell = event.target as HTMLElement;
    const season = this.weeks()?.seasons.find(({ name }) => name === this.season.current());
    if (!season) return;
    event.preventDefault();
    const [apartment, row] = cell.dataset['pick']!.split('-').map(Number);
    const { months } = this.months(season);
    const from = months.findIndex(({ weeks }) => weeks.some((week) => week.row === row));
    const to = months[from + by];
    if (!to) return;
    const place = months[from].weeks.findIndex((week) => week.row === row);
    const { arrival } = to.weeks[Math.min(place, to.weeks.length - 1)];
    this.cell({ season: season.name, apartment, arrival })?.focus();
  }

  // The bar goes with its button, so the focus returns to the week that was chosen, or to the
  // heading for a passed week, which has no row. A pointer leaves the page where it is: the
  // browser would scroll a price out of view to it.
  protected clear(event: MouseEvent) {
    const cell = this.cell(this.chosen()) ?? this.host.nativeElement.querySelector('h2')!;
    this.chosen.set(null);
    cell.focus({ preventScroll: event.detail > 0 });
  }

  // The grid enters where the focus last left it, which after a change of season is not the
  // chosen week. By keyboard from outside, the list enters at the chosen week if it is shown.
  private readonly enter = (event: FocusEvent) => {
    const pick = this.chosen();
    const panels = this.panels()?.nativeElement;
    const from = event.target as HTMLElement;
    // The buttons to the weeks around the main weeks lie in the panels but are no cells.
    if (!panels?.contains(from) || !from.matches('[data-pick]')) return;
    // A cell of the column fading out stays the tab stop until the grid's next render.
    if (from.hasAttribute('data-fading')) {
      event.stopPropagation();
      from
        .closest('.weeks-row')!
        .querySelector<HTMLElement>(`[aria-colindex="${this.tab() + 2}"]`)!
        .focus();
      return;
    }
    const to = pick && this.shown(pick.season, pick.apartment) && this.cell(pick);
    const outside = !(event.relatedTarget as Element | null)?.matches('[data-pick]');
    if (to && to !== from && outside && !this.revealing && from.matches(':focus-visible')) {
      event.stopPropagation();
      to.focus();
      return;
    }
    // The grid moves its tab stop only at its next render: a Tab before that, as right after
    // Page Up, would go back to the old one.
    panels.querySelector('[tabindex="0"]')?.setAttribute('tabindex', '-1');
    from.setAttribute('tabindex', '0');
  };

  private cell(pick: Week | null) {
    const row = pick && this.weekOf(pick).row;
    return pick && row! >= 0
      ? this.panels()?.nativeElement.querySelector<HTMLElement>(
          `[data-for=${pick.season}] [data-pick="${pick.apartment}-${row}"]`,
        )
      : undefined;
  }

  // The apartment before or after the shown one, round the list.
  protected beside(step: number) {
    const { apartments } = this.weeks()!;
    return apartments[(this.tab() + step + apartments.length) % apartments.length];
  }

  // The pressed button's header is hidden, and so is the grid's active cell, which the grid then
  // focuses in the new apartment's column, scrolling to it. The focus goes to the same button in
  // the new header, and the page stays where it was. The columns cross-fade, as the seasons do
  // from the header: the old one stays shown over the new one until it has faded.
  protected turn(step: number) {
    const top = scrollY;
    const grid = this.host.nativeElement.querySelector('.weeks-grid')!;
    const column = (index: number) => [
      ...grid.querySelectorAll<HTMLElement>(`[aria-colindex="${index + 2}"]`),
    ];
    this.fades.forEach((fade) => fade.cancel());
    const gone = (one: Element) => {
      one.removeAttribute('data-fading');
      one.removeAttribute('inert');
    };
    grid.querySelectorAll('[data-fading]').forEach(gone);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const old = column(this.tab());
    // Its header's buttons out of reach; its cells stay, as the grid's tab stop may be one.
    if (!still) {
      old.forEach((one) => one.setAttribute('data-fading', ''));
      old.find((one) => one.role === 'columnheader')!.setAttribute('inert', '');
    }
    const { apartments } = this.weeks()!;
    this.tab.set(apartments.indexOf(this.beside(step)));
    this.chosen.set(null);
    afterNextRender(
      {
        read: () => {
          grid
            .querySelector<HTMLElement>(`.weeks-columns > :not(.elsewhere) [data-step="${step}"]`)!
            .focus({ preventScroll: true });
          scrollTo({ top, behavior: 'instant' });
          if (still) return;
          const timing = { duration: 600, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' };
          this.fades = [
            ...old.map((one) => one.animate({ opacity: [1, 0] }, timing)),
            ...column(this.tab()).map((one) => one.animate({ opacity: [0, 1] }, timing)),
          ];
          Promise.all(this.fades.map((fade) => fade.finished)).then(
            () => old.forEach(gone),
            // Cancelled by the next press.
            () => undefined,
          );
        },
      },
      { injector: this.injector },
    );
  }
  private fades: Animation[] = [];

  protected slide() {
    const to = this.other(this.season.current());
    this.direction = to === this.weeks()!.seasons[1] ? 1 : -1;
    this.announced.set(`${this.texts.weeks.title} ${dated(this.texts, to)}`);
    this.season.switch(to.name);
  }

  // Before the change: the rows shown now and their box. After it, the old rows are held in
  // view while they leave.
  private move(to: SeasonName) {
    const direction = this.direction;
    this.direction = 0;
    const box = this.panels()?.nativeElement;
    const old = box?.querySelector<HTMLElement>(`[data-for=${this.season.current()}]`);
    const before = box?.getBoundingClientRect();
    return () => {
      const next = box?.querySelector<HTMLElement>(`[data-for=${to}]`);
      if (!box || !old || !next || !this.swap(box, old, next, direction, before!)) return;
      // A chosen week's bar returns with its season once the colours have changed: shown during
      // the change, Edge drew its button's label in white.
      const bar = this.host.nativeElement.querySelector<HTMLElement>(`.pick:has([data-for=${to}])`);
      bar?.animate({ opacity: [0, 1] }, { duration: 250, delay: 450, fill: 'backwards' });
    };
  }
}
