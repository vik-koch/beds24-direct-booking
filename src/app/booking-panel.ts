import { Grid, GridCell, GridRow } from '@angular/aria/grid';
import { DOCUMENT, isPlatformBrowser, Location } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  InjectionToken,
  Injector,
  PLATFORM_ID,
  signal,
  ViewEncapsulation,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArrowLeft,
  lucideArrowRight,
  lucideCalendar,
  lucideChevronLeft,
  lucideChevronRight,
  lucideInfo,
  lucideList,
} from '@ng-icons/lucide';
import type { Listing } from '../beds24/client';
import type { FreeWeeks } from '../beds24/weeks';
import site from '../content/generated/site';
import type { SeasonName } from '../content/names';
import { BookingBar, type BarLine } from './booking-bar';
import { atBest, Choice, seasonOf, taxed, taxFor, tooSmall, type View } from './choice';
import { GuestCounts } from './guest-counts';
import { Season } from './season';
import { swapper } from './swap';
import {
  addDays,
  address,
  fill,
  formatMoney,
  formatStay,
  LANGUAGE,
  replaceQuery,
  TEXTS,
} from './texts';

type SeasonWeeks = FreeWeeks['seasons'][number];
interface Stay {
  arrival: string;
  departure: string;
  price: number | null;
}
// A day of a month's calendar, which may be one of the month before or after; a free week's
// first day starts it.
interface Day {
  date: string;
  day: number;
  start?: Stay;
  booked: boolean;
  label: string;
}
interface Month {
  key: string;
  name: string;
  stays: Stay[];
  rows: Day[][];
}

// Each season's shown month, by its key. In the root injector, so that it outlives a change of
// language, which replaces the page's components.
const shownMonths = new InjectionToken('booking panel months', {
  providedIn: 'root',
  factory: () => signal<Partial<Record<SeasonName, string>>>({}),
});

// The apartment page's booking panel: a week of the shown season, one month at a time as a list
// or a calendar, the guests within Beds24's limits, the total and the way on to booking. As in
// the free-weeks list, both seasons are in the page and the page's season attribute shows one.
// The choice lives in the address, so a reload or a shared link keeps it.
@Component({
  encapsulation: ViewEncapsulation.None,
  selector: 'app-booking-panel',
  imports: [NgIcon, BookingBar, GuestCounts, Grid, GridRow, GridCell],
  providers: [
    provideIcons({
      lucideArrowLeft,
      lucideArrowRight,
      lucideCalendar,
      lucideChevronLeft,
      lucideChevronRight,
      lucideInfo,
      lucideList,
    }),
  ],
  template: `
    <!-- The season is shown by the header's switch, the month and the other season's button; the
         section's name says it. -->
    <section id="booking" aria-labelledby="booking-title booking-season">
      <h2 id="booking-title" tabindex="-1">{{ texts.panel.title }}</h2>
      @if (shownSeason(); as shown) {
        <span id="booking-season" hidden>{{ dated(shown) }}</span>
      }
      <div class="panel" [attr.data-blocked]="blocked() ? '' : null">
        @if (weeks && limits) {
          <div class="panel-line">
            @if (weeks.seasons[0].years && weeks.seasons.length === 2) {
              <!-- One button whose label follows the season, so that it keeps the focus. -->
              <button type="button" class="other-season stack" (click)="slide()">
                @for (season of weeks.seasons; track season.name) {
                  <span [attr.data-for]="season.name">
                    @if ($first) {
                      {{ dated(other(season.name)) }}
                      <ng-icon name="lucideArrowRight" aria-hidden="true" />
                    } @else {
                      <ng-icon name="lucideArrowLeft" aria-hidden="true" />
                      {{ dated(other(season.name)) }}
                    }
                  </span>
                }
              </button>
            }
            <div
              class="views"
              role="radiogroup"
              [attr.aria-label]="texts.panel.views.label"
              [attr.data-view]="view()"
            >
              <span class="views-knob" aria-hidden="true"></span>
              @for (name of views; track name) {
                <label [title]="texts.panel.views[name]">
                  <input
                    type="radio"
                    name="view"
                    [checked]="view() === name"
                    (change)="show(name)"
                    [attr.aria-label]="texts.panel.views[name]"
                  />
                  <ng-icon [name]="name === 'list' ? 'lucideList' : 'lucideCalendar'" />
                </label>
              }
            </div>
          </div>
          <p class="sr-only" aria-live="polite">{{ announced() }}</p>
          <div class="panel-seasons">
            @for (season of weeks.seasons; track season.name) {
              <div class="panel-season" [attr.data-for]="season.name">
                @if (season.state === 'open') {
                  @let shown = month(season);
                  @let months = monthsOf(season);
                  <!-- The buttons stay over the months, whose names move with them. -->
                  <div class="month-head">
                    <button
                      type="button"
                      class="icon-button"
                      [attr.aria-label]="texts.panel.previous"
                      [disabled]="shown === 0"
                      (click)="page(season, -1)"
                    >
                      <ng-icon name="lucideChevronLeft" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      class="icon-button"
                      [attr.aria-label]="texts.panel.next"
                      [disabled]="shown === months.length - 1"
                      (click)="page(season, 1)"
                    >
                      <ng-icon name="lucideChevronRight" aria-hidden="true" />
                    </button>
                  </div>
                  <div class="months">
                    @for (month of months; track month.key) {
                      <div
                        class="month"
                        [attr.data-month]="$index"
                        [attr.data-current]="$index === shown ? '' : null"
                      >
                        @let name = 'month-' + season.name + '-' + $index;
                        <h3 class="month-name" [id]="name">{{ month.name }}</h3>
                        <!-- As on the home page: a grid whose cells choose a week, and choose it no
                           more when it is chosen. A row or a day of the month before or after
                           leads to that month. -->
                        @let stop = stopIn(season.name, month);
                        @if (view() === 'list') {
                          <div
                            class="month-weeks"
                            ngGrid
                            enableSelection
                            selectionMode="explicit"
                            rowWrap="nowrap"
                            colWrap="nowrap"
                            [attr.aria-labelledby]="name"
                          >
                            @for (stay of month.stays; track stay.arrival) {
                              <div
                                class="week"
                                ngGridRow
                                [class.full]="stay.price === null"
                                [class.outside]="!stay.arrival.startsWith(month.key)"
                                [class.chosen]="isChosen(season.name, stay)"
                              >
                                <!-- Every week starts on the same weekday, so a row leaves it
                                   out; the row header's label says it. -->
                                <span
                                  role="rowheader"
                                  aria-colindex="1"
                                  [attr.aria-label]="stayText(stay, spoken)"
                                  >{{ stayText(stay, short) }}</span
                                >
                                <span
                                  ngGridCell
                                  class="week-cell"
                                  [colIndex]="2"
                                  [selectable]="stay.price !== null || isChosen(season.name, stay)"
                                  [selected]="isChosen(season.name, stay)"
                                  (selectedChange)="select($event, season, stay)"
                                  [tabindex]="stop ? (stop === stay.arrival ? 0 : -1) : undefined"
                                  [attr.data-date]="stay.arrival"
                                  (click)="guard($event, open(season.name, stay))"
                                  (keydown)="keys($event, season, open(season.name, stay))"
                                  >{{
                                    stay.price === null ? texts.weeks.taken : money(stay.price)
                                  }}</span
                                >
                              </div>
                            }
                          </div>
                        } @else {
                          <div
                            class="calendar"
                            ngGrid
                            enableSelection
                            selectionMode="explicit"
                            rowWrap="nowrap"
                            colWrap="nowrap"
                            [attr.aria-labelledby]="name"
                          >
                            <div class="calendar-row" role="row" aria-rowindex="1">
                              @for (name of weekdays; track $index) {
                                <span
                                  role="columnheader"
                                  class="weekday-name"
                                  [attr.aria-label]="name.long"
                                  >{{ name.short }}</span
                                >
                              }
                            </div>
                            @for (row of month.rows; track $index) {
                              <div class="calendar-row" ngGridRow [rowIndex]="$index + 2">
                                @for (cell of row; track cell.date) {
                                  @let band = bandOf(season.name, cell.date);
                                  <span
                                    ngGridCell
                                    class="day"
                                    [class.outside]="!cell.date.startsWith(month.key)"
                                    [class.in-band]="band.in"
                                    [class.band-start]="band.start"
                                    [class.band-end]="band.end"
                                    [selectable]="!!cell.start || band.start"
                                    [selected]="band.start"
                                    (selectedChange)="
                                      cell.start && select($event, season, cell.start)
                                    "
                                    [attr.aria-label]="cell.label"
                                    [tabindex]="stop ? (stop === cell.date ? 0 : -1) : undefined"
                                    [attr.data-date]="cell.date"
                                    (click)="
                                      guard($event, !!cell.start && open(season.name, cell.start))
                                    "
                                    (keydown)="
                                      keys(
                                        $event,
                                        season,
                                        !!cell.start && open(season.name, cell.start)
                                      )
                                    "
                                    ><span
                                      [class.start]="cell.start"
                                      [class.booked]="cell.booked"
                                      >{{ cell.day }}</span
                                    ></span
                                  >
                                }
                              </div>
                            }
                          </div>
                        }
                      </div>
                    }
                  </div>
                } @else {
                  <p class="panel-empty">
                    {{ fill(texts.weeks[season.state], { season: dated(season) }) }}
                  </p>
                }
              </div>
            }
          </div>
          <!-- Beside the weeks on a tablet. -->
          <div class="panel-side">
            <div class="guests card-part">
              <h3>{{ texts.panel.guests }}</h3>
              <app-guest-counts [asked]="asked()" />
              <!-- Beside the counts that would make the apartment fit. -->
              <p class="small-note" role="status">
                @if (small(); as small) {
                  <ng-icon name="lucideInfo" aria-hidden="true" />{{ small }}
                }
              </p>
            </div>
            <!-- A season with no week to choose has no total and no button, unless a link's week
             of it is chosen, which shows as blocked. -->
            @for (season of weeks.seasons; track season.name) {
              @if (season.state === 'open' || pickIn(season.name)) {
                <div class="outcome card-part" [attr.data-for]="season.name">
                  @if (pickIn(season.name); as stay) {
                    <dl class="total">
                      <div>
                        <dt>{{ stayText(stay) }}</dt>
                        <dd>{{ stay.price === null ? texts.weeks.taken : money(stay.price) }}</dd>
                      </div>
                      <!-- A week booked or passed since has no price, and so no total. -->
                      @if (stay.price !== null) {
                        @if (taxLine(); as tax) {
                          <div>
                            <dt>
                              {{ texts.book.tax }}&ngsp;<span class="basis">{{ tax.text }}</span>
                            </dt>
                            <dd>{{ money(tax.amount) }}</dd>
                          </div>
                        }
                        <div class="sum">
                          <dt>{{ texts.panel.total }}</dt>
                          <dd>{{ money(stay.price + (taxLine()?.amount ?? 0)) }}</dd>
                        </div>
                      }
                    </dl>
                    @if (bookable && !blocked() && choice.ages().includes(null)) {
                      <!-- No address to open elsewhere until every age is chosen. -->
                      <button type="button" class="button wide" (click)="ask()">
                        {{ texts.panel.book }}<ng-icon name="lucideArrowRight" aria-hidden="true" />
                      </button>
                    } @else if (bookable && !blocked()) {
                      <a class="button wide" [href]="bookingLink(stay)"
                        >{{ texts.panel.book }}<ng-icon name="lucideArrowRight" aria-hidden="true"
                      /></a>
                    } @else if (bookable) {
                      <button type="button" class="button wide" disabled>
                        {{ texts.panel.book }}
                      </button>
                    }
                    @if (stay.price === null) {
                      <!-- The bar and its cross are not there on a desktop. A group the
                       apartment cannot take changes instead. -->
                      <button type="button" class="text-button below-button" (click)="clear()">
                        {{ texts.weeks.clear }}
                      </button>
                    }
                  } @else {
                    @let from = texts.panel.from.split('{price}');
                    <p class="from">
                      {{ from[0] }}<strong>{{ money(lowest(season)) }}</strong
                      >{{ from[1] }}
                    </p>
                    @if (bookable) {
                      <button type="button" class="button wide" disabled>
                        {{ texts.panel.choose }}
                      </button>
                    }
                  }
                  @if (!bookable) {
                    <p class="small-note closed">
                      <ng-icon name="lucideInfo" aria-hidden="true" />{{
                        texts.book.unavailable.text
                      }}
                    </p>
                  }
                </div>
              }
            }
          </div>
        } @else {
          <p class="panel-empty">{{ texts.weeks.unavailable }}</p>
        }
      </div>
    </section>
    @if (weeks && limits) {
      <app-booking-bar
        [lines]="barLines()"
        [shown]="barShown()"
        (cleared)="clear()"
        (pressed)="onward()"
      />
    }
  `,
  styles: `
    @layer components {
      .booking {
        display: block;

        /* On a phone the bar stays at the screen's foot. */
        .booking-bar {
          position: fixed;
          inset: auto 1rem 1rem;
          z-index: 15;

          @media (min-width: 64rem) {
            display: none;
          }
        }

        /* Beside the content it stays in view, and one taller than the window scrolls with the
           page until its foot shows (--height, measured). The page aligns it, never stretched. */
        @media (min-width: 64rem) {
          position: sticky;
          top: min(5.5rem, 100dvh - var(--height, 0px) - 1rem);
        }
      }

      /* Beside the content the panel stands at the page's top: a jump to it, as from the booking
         step's way back, leaves the page there. */
      @media (min-width: 64rem) {
        #booking {
          scroll-margin-top: 100vh;
        }
      }

      .panel {
        /* The chosen week's colours; a week that cannot be booked takes a disabled button's. */
        --pill: var(--color-accent);
        --on-pill: var(--color-on-accent);
        --band: var(--color-accent-soft);
        /* The phone bar brings the panel's foot where its own foot was, 1rem above the screen's. */
        scroll-margin-bottom: 1rem;

        &[data-blocked] {
          --pill: var(--color-line);
          --on-pill: var(--color-ink-soft);
          --band: color-mix(in srgb, var(--color-line) 50%, transparent);
        }

        h3 {
          font-size: 1.0625rem;
          font-weight: var(--font-weight-medium);
        }
      }

      /* The way to the other season, and the view's switch at the end of the line. */
      .panel-line {
        display: flex;
        align-items: center;
        justify-content: space-between;
        column-gap: 1rem;
      }

      .panel .other-season {
        justify-items: start;
        font-size: 0.9375rem;
      }

      .booking .views {
        margin-left: auto;
        background: var(--color-ground);
      }

      /* The seasons, and in each its months, lie in one place, so one can slide over another.
         Each clips at the card's edges, which a move crosses whole; the focus rings of the parts
         at the sides have room inside. */
      .panel-seasons,
      .months {
        display: grid;
        margin-inline: calc(-1 * var(--inset));
        padding-inline: var(--inset);
        overflow: clip;
      }

      /* The room above is the season's, so the ring of a month's button fits in its clip. */
      .panel-season {
        position: relative;
        grid-area: 1 / 1;
        align-self: start;
        padding-top: 0.5rem;
      }

      /* Over the months' first line, which holds their names. */
      .month-head {
        position: absolute;
        inset: 0.5rem 0 auto;
        z-index: 1;
        display: flex;
        justify-content: space-between;
        pointer-events: none;

        .icon-button {
          pointer-events: auto;
        }
      }

      /* The name, then six lines in both views, the list's below as much room as the calendar's
         weekdays: as tall as each other in every month, so nothing below moves. */
      .months {
        --day: var(--size-control-small);
        --gap: 0.25rem;
        --head: 1.5rem;
        height: calc(
          var(--size-control) + var(--head) + 6 * var(--gap) + 6 * var(--day) + 0.375rem
        );

        > * {
          grid-area: 1 / 1;
        }

        > :not([data-current], [data-leaving]) {
          display: none;
        }
      }

      /* What is moving out takes no clicks. */
      .booking [data-leaving] {
        pointer-events: none;
      }

      .month {
        padding-bottom: 0.375rem;
      }

      .month-name {
        line-height: var(--size-control);
        text-align: center;
      }

      .month-weeks,
      .calendar {
        display: grid;
        gap: var(--gap);
      }

      .month-weeks {
        padding-top: calc(var(--head) + var(--gap));
      }

      /* The cell is the price, but the whole row chooses it and is its pill. */
      .week {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        min-height: var(--day);
        padding: 1px 0.75rem 0;
        border-radius: var(--radius-control);
        white-space: nowrap;

        &.full {
          color: var(--color-ink-soft);
        }

        &:not(.full) {
          cursor: pointer;
        }

        &.chosen {
          background: var(--pill);
          color: var(--on-pill);
        }

        &:has(:focus-visible) {
          outline: var(--focus-ring);
          outline-offset: 2px;
        }

        /* On the narrowest screens a smaller size keeps both on one line. */
        @media (max-width: 22.4375rem) {
          font-size: 1rem;
        }
      }

      .week-cell {
        &:focus-visible {
          outline: none;
        }

        &::after {
          content: '';
          position: absolute;
          inset: 0;
        }

        .week:not(.full) & {
          font-weight: var(--font-weight-medium);
        }

        .week:not(.full, .chosen) & {
          color: var(--color-accent);
        }
      }

      /* Weeks and days of the month before or after, there to lead to it, in the soft ink. */
      .week.outside:not(.chosen),
      .week.outside:not(.chosen) .week-cell,
      .day.outside:not(.band-start, .band-end) > * {
        border-color: currentcolor;
        color: var(--color-ink-soft);
      }

      /* A week's band runs from its first day to its last, and rounds off at a row's ends. */
      .calendar-row {
        display: grid;
        grid-template-columns: repeat(7, minmax(0, 1fr));
        text-align: center;
      }

      .weekday-name {
        color: var(--color-ink-soft);
        font-size: 0.8125rem;
        line-height: var(--head);
      }

      .day {
        display: grid;
        place-items: center;
        height: var(--day);

        &:has(.start) {
          cursor: pointer;
        }

        &:focus-visible {
          outline: none;

          > * {
            outline: var(--focus-ring);
            outline-offset: 2px;
          }
        }

        > * {
          display: grid;
          place-items: center;
          width: min(2.5rem, 100%);
          height: var(--day);
          border-radius: var(--radius-control);
        }

        .booked {
          color: var(--color-ink-soft);
          text-decoration: line-through;
        }

        &.in-band {
          background: var(--band);

          &:first-child {
            border-radius: var(--radius-control) 0 0 var(--radius-control);
          }

          &:last-child {
            border-radius: 0 var(--radius-control) var(--radius-control) 0;
          }
        }

        /* The band starts and ends under the middle of its pills, not at the cell's edge. */
        &.band-start {
          background: linear-gradient(to right, transparent 50%, var(--band) 50%);
        }

        &.band-end {
          background: linear-gradient(to left, transparent 50%, var(--band) 50%);
        }

        /* A blocked week's ends lose the outline that offers a week. */
        &.band-start > *,
        &.band-end > * {
          border-color: var(--pill);
          background: var(--pill);
          color: var(--on-pill);
          text-decoration: none;
        }
      }

      .start {
        border: 1px solid var(--color-accent);
        color: var(--color-accent);
        font-weight: var(--font-weight-medium);
      }

      .panel-empty {
        margin-top: 0.75rem;
        color: var(--color-ink-soft);

        .panel-season > & {
          margin-bottom: 1rem;
        }
      }

      /* The months' last line has some air below it already. */
      .panel-side > .guests {
        margin-top: 0.5rem;
      }

      /* The tax's calculation on a line of its own below its name, the amount beside it, as its
         result; the two lines as close as a button's. */
      .basis {
        display: block;
      }

      .total div:has(.basis) {
        align-items: last baseline;
        line-height: 1.25;
      }

      .guests h3 {
        margin-bottom: 0.5rem;
      }

      .small-note:not(:empty) {
        margin-top: 0.75rem;
      }

      /* Where the panel spans a tablet's page: the weeks on the left, the guests, the total and
         the button on the right. */
      @media (48rem <= width < 64rem) {
        .panel:has(.panel-side) {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          column-gap: 2.5rem;
        }

        /* The button at the card's foot, below the weeks' last line. */
        .panel-side {
          display: flex;
          flex-direction: column;
          grid-column: 2;
          grid-row: 1 / span 2;

          > .guests {
            margin-top: 0;
            padding-top: 0;
            border-top: 0;
          }

          .outcome {
            display: flex;
            flex: 1;
            flex-direction: column;

            > :is(.total, .from) {
              margin-bottom: 1rem;
            }

            > :is(.button, .closed) {
              margin-top: auto;
            }
          }
        }
      }
    }
  `,
  host: { class: 'booking' },
})
export class BookingPanel {
  protected readonly texts = inject(TEXTS);
  private readonly language = inject(LANGUAGE);
  private readonly season = inject(Season);
  private readonly location = inject(Location);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly route = inject(ActivatedRoute).snapshot;
  protected readonly fill = fill;
  protected readonly views = ['list', 'calendar'] as const;

  protected readonly weeks: FreeWeeks | null = this.route.data['weeks'];
  // Where Beds24's settings do not let the site book it, no button offers it.
  protected readonly bookable = !!this.weeks?.apartments[0]?.bookable;
  protected readonly limits: Listing | null = this.route.data['listing'];
  private readonly slug: string = this.route.params['slug'];
  private readonly name = site.apartments.find(({ slug }) => slug === this.slug)!.name;

  private readonly dates = new Intl.DateTimeFormat(this.language.tag, {
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
    timeZone: 'UTC',
  });
  protected readonly short = new Intl.DateTimeFormat(this.language.tag, {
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
  private readonly monthYear = new Intl.DateTimeFormat(this.language.tag, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  private readonly dayMonth = new Intl.DateTimeFormat(this.language.tag, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  private readonly plural = new Intl.PluralRules(this.language.tag);
  // Monday first; a short weekday's full stop, as in "Mo.", is left out.
  protected readonly weekdays = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(Date.UTC(2024, 0, 1 + i));
    const name = (weekday: 'short' | 'long') =>
      new Intl.DateTimeFormat(this.language.tag, { weekday, timeZone: 'UTC' }).format(date);
    return { short: name('short').replace('.', ''), long: name('long') };
  });

  private readonly months = inject(shownMonths);
  protected readonly chosen = signal<{ season: SeasonName; arrival: string } | null>(null);
  protected readonly choice = inject(Choice);
  // In the root injector, so that links carry it to the next apartment.
  protected readonly view = this.choice.view;
  // Why the apartment cannot take the guests, by its own limits, which the choice for every
  // apartment may exceed. An unset age that could make the group fit is asked for first.
  protected readonly small = computed(
    () =>
      this.limits &&
      tooSmall(
        this.texts,
        this.language.tag,
        this.limits,
        this.slug,
        atBest(this.slug, this.choice.group()),
      ),
  );
  protected readonly announced = signal('');
  protected readonly asked = signal(false);
  private readonly document = inject(DOCUMENT);
  // As the server's script left it at the first paint.
  protected readonly barShown = signal(
    this.document.querySelector<HTMLElement>('.booking-bar')?.hidden !== true,
  );
  // Set by the panel's button: the next season comes from the right, the current from the left.
  private direction = 0;
  private readonly swapSeason = swapper();
  private readonly swapMonth = swapper();

  protected readonly taxLine = computed(() => {
    const tax = this.weeks?.tax;
    if (!tax || !this.limits) return null;
    const count = taxed(this.limits, this.choice.group());
    const forms = this.limits.asksChildren ? this.texts.panel.adults : this.texts.weeks.guests;
    const guests = fill(this.plural.select(count) === 'one' ? forms.one : forms.other, { count });
    return {
      text: fill(this.texts.panel.tax[tax.per], {
        guests,
        nights: 7,
        amount: this.money(tax.amount),
      }),
      amount: taxFor(tax, count),
    };
  });

  // The bar's line per season: the chosen week's price, or the season's lowest. The total with the
  // tax, which depends on the guests, is the panel's.
  protected readonly barLines = computed(() =>
    this.weeks!.seasons.flatMap((season): BarLine[] => {
      const stay = this.pickIn(season.name);
      if (stay)
        return [
          {
            season: season.name,
            name: this.name,
            before: '',
            amount: this.blocked() ?? this.money(stay.price!),
            after: '',
            detail: this.stayText(stay),
            link: null,
            label: this.bookable ? this.texts.panel.bar.book : '',
            chosen: true,
            blocked: !!this.blocked(),
          },
        ];
      if (season.state !== 'open') return [];
      const [before, after] = this.texts.panel.from.split('{price}');
      return [
        {
          season: season.name,
          name: '',
          before,
          amount: this.money(this.lowest(season)),
          after,
          detail: '',
          link: null,
          label: this.bookable ? this.texts.panel.bar.choose : '',
          chosen: false,
          blocked: false,
        },
      ];
    }),
  );

  constructor() {
    this.read();
    // At the first paint the bar shows unless the panel is already in view, as on a tall tablet.
    if (!this.browser) {
      const script = this.document.createElement('script');
      script.textContent =
        '{let b=document.querySelector(".booking-bar");' +
        'let p=document.querySelector("#booking .panel");' +
        'if(b&&p.getBoundingClientRect().top<innerHeight)b.hidden=true}';
      this.document.body.appendChild(script);
    }
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(this.season.watch((name) => this.move(name)));
    afterNextRender(() => {
      const panel = this.host.querySelector('.panel')!;
      // The root reaches far above the screen, so a panel scrolled past counts as seen.
      const seen = new IntersectionObserver(([entry]) => this.barShown.set(!entry.isIntersecting), {
        rootMargin: '100000px 0px 0px',
      });
      seen.observe(panel);
      const sized = new ResizeObserver(() =>
        this.host.style.setProperty('--height', `${this.host.offsetHeight}px`),
      );
      sized.observe(this.host);
      destroyRef.onDestroy(() => {
        seen.disconnect();
        sized.disconnect();
      });
    });
  }

  // The address's choice: a free week of either season, and the guests within the limits.
  private read() {
    const query = this.route.queryParamMap;
    const arrival = query.get('arrival') ?? '';
    // Also a week booked or passed since, which stays chosen as blocked.
    const season = this.weeks && seasonOf(this.weeks, arrival);
    // A month browsed to before a change of language stays shown.
    if (season) {
      this.chosen.set({ season: season.name, arrival });
      if (!this.months()[season.name])
        this.months.update((months) => ({ ...months, [season.name]: arrival.slice(0, 7) }));
    }
    // The week's departure comes from its arrival, and a week outside the seasons, such as last
    // year's, leaves the address; without the weeks, while Beds24 cannot be reached, the address
    // keeps its arrival for a later visit.
    if (this.browser)
      replaceQuery(this.location, (params) => {
        params.delete('departure');
        if (this.weeks && !season) params.delete('arrival');
      });
    this.carry();
    if (this.weeks) this.choice.limit(Object.values(this.weeks.capacities));
  }

  // The weeks by the month they arrive in, with the week before that ends in it, and each month
  // as a calendar of six rows from the Monday before its first day.
  private readonly monthCache = new Map<SeasonName, Month[]>();
  protected monthsOf(season: SeasonWeeks): Month[] {
    const cached = this.monthCache.get(season.name);
    if (cached) return cached;
    const stays: Stay[] = season.weeks.map(({ arrival, departure, prices }) => ({
      arrival,
      departure,
      price: prices[0],
    }));
    const keys = [...new Set(stays.map(({ arrival }) => arrival.slice(0, 7)))];
    const months = keys.map((key) => {
      const first = new Date(`${key}-01`);
      const lead = (first.getUTCDay() + 6) % 7;
      const days = Array.from({ length: 42 }, (_, i): Day => {
        const date = addDays(`${key}-01`, i - lead);
        const start = stays.find((stay) => stay.arrival === date && stay.price !== null);
        const booked = stays.some(
          (stay) => stay.price === null && stay.arrival <= date && date < stay.departure,
        );
        const named = this.dayMonth.format(new Date(date));
        return {
          date,
          day: Number(date.slice(8)),
          start,
          booked,
          label: start
            ? `${this.stayText(start, this.spoken)}, ${this.money(start.price!)}`
            : booked
              ? `${named}, ${this.texts.weeks.taken}`
              : named,
        };
      });
      return {
        key,
        name: this.monthYear.format(first),
        stays: stays.filter(
          ({ arrival, departure }) => departure.startsWith(key) || arrival.startsWith(key),
        ),
        rows: Array.from({ length: 6 }, (_, row) => days.slice(row * 7, row * 7 + 7)),
      };
    });
    this.monthCache.set(season.name, months);
    return months;
  }

  // The month browsed to or of the address's week, else the first with a free week.
  protected month(season: SeasonWeeks) {
    const months = this.monthsOf(season);
    const shown = months.findIndex(({ key }) => key === this.months()[season.name]);
    if (shown >= 0) return shown;
    const free = months.findIndex(({ key, stays }) =>
      stays.some(({ arrival, price }) => price !== null && arrival.startsWith(key)),
    );
    return Math.max(free, 0);
  }

  protected readonly shownSeason = computed(() =>
    this.weeks?.seasons[0].years
      ? this.weeks.seasons.find(({ name }) => name === this.season.current())
      : undefined,
  );

  protected dated(season: SeasonWeeks) {
    const name = this.texts.seasons[season.name]!;
    return season.years ? `${name} ${season.years}` : name;
  }

  protected other(name: SeasonName) {
    return this.weeks!.seasons.find((season) => season.name !== name)!;
  }

  protected range(from: number, to: number) {
    return Array.from({ length: Math.max(to - from + 1, 0) }, (_, i) => from + i);
  }

  protected stayText(stay: Stay, dates = this.dates) {
    return formatStay(dates, stay);
  }

  protected money(amount: number) {
    return formatMoney(this.language.tag, this.weeks!.currency, amount);
  }

  protected lowest(season: SeasonWeeks) {
    return Math.min(...season.weeks.flatMap(({ prices }) => prices[0] ?? []));
  }

  // Tab enters a month at its chosen week, wherever the focus last left the month.
  protected stopIn(season: SeasonName, month: Month) {
    const pick = this.chosen();
    if (pick?.season !== season) return null;
    const here =
      this.view() === 'list'
        ? month.stays.some(({ arrival }) => arrival === pick.arrival)
        : month.rows.some((row) => row.some(({ date }) => date === pick.arrival));
    return here ? pick.arrival : null;
  }

  protected isChosen(season: SeasonName, stay: Stay) {
    const pick = this.chosen();
    return pick?.season === season && pick.arrival === stay.arrival;
  }

  // The chosen week, or its days alone once it is no longer offered.
  protected pickIn(season: SeasonName): Stay | null {
    const pick = this.chosen();
    if (pick?.season !== season) return null;
    const seasonWeeks = this.weeks!.seasons.find(({ name }) => name === season)!;
    const stay = this.monthsOf(seasonWeeks)
      .flatMap(({ stays }) => stays)
      .find(({ arrival }) => arrival === pick.arrival);
    return stay ?? { arrival: pick.arrival, departure: addDays(pick.arrival, 7), price: null };
  }

  // Why the chosen week cannot be booked, if it cannot.
  protected readonly blocked = computed(() => {
    const pick = this.chosen();
    if (!pick) return null;
    if (this.pickIn(pick.season)!.price === null) return this.texts.weeks.gone;
    return this.small() ? this.texts.weeks.small : null;
  });

  // The chosen week's days in a calendar: from its first day to its last.
  protected bandOf(season: SeasonName, date: string) {
    const pick = this.pickIn(season);
    if (!pick) return { in: false, start: false, end: false };
    return {
      in: date > pick.arrival && date < pick.departure,
      start: date === pick.arrival,
      end: date === pick.departure,
    };
  }

  protected bookingLink({ arrival }: Stay) {
    const query = new URLSearchParams({ arrival });
    this.choice.put(query);
    return `${address(this.language, 'book', this.slug)}?${query}`;
  }

  // Going on needs every child's age: the pills say so, and the focus goes to the first unset.
  protected ask() {
    this.asked.set(true);
    this.document.getElementById(`child-${this.choice.ages().indexOf(null) + 1}`)!.focus();
  }

  // A week chosen in the month before or after shows that month.
  protected select(selected: boolean, season: SeasonWeeks, stay: Stay) {
    if (selected) this.chosen.set({ season: season.name, arrival: stay.arrival });
    else if (this.isChosen(season.name, stay)) this.chosen.set(null);
    this.keep();
    const to = this.monthsOf(season).findIndex(({ key }) => stay.arrival.startsWith(key));
    const from = this.month(season);
    if (selected && to !== from) this.page(season, to - from, stay.arrival);
  }

  // The bar's cross. The focus goes to the button that takes its place: the week in the panel
  // lies below the screen.
  protected clear() {
    this.chosen.set(null);
    this.keep();
    afterNextRender(
      () =>
        (
          [
            ...this.host.querySelectorAll<HTMLElement>(
              `.booking-bar [data-for=${this.season.current()}] .button`,
            ),
          ].find((button) => button.checkVisibility()) ??
          this.document.getElementById('booking-title')!
        ).focus(),
      { injector: this.injector },
    );
  }

  // The bar's button. A week that fits brings the panel's foot, its total and booking button, to
  // the screen's foot, and the focus to the button, or to an age still to choose; otherwise the
  // focus goes to the heading.
  protected onward() {
    const book = this.host.querySelector<HTMLElement>(
      `.outcome[data-for=${this.season.current()}] .button:not(:disabled)`,
    );
    if (!book) return this.document.getElementById('booking-title')!.focus();
    if (this.choice.ages().includes(null)) return this.ask();
    book.focus({ preventScroll: true });
    this.host.querySelector('.panel')!.scrollIntoView({ block: 'end' });
  }

  // A click on a day or a booked week that does not start a free one would clear the chosen
  // week; so would Enter or Space on it. Page Up and Page Down show the month before or after.
  protected guard(event: Event, free: boolean) {
    if (!free) event.stopPropagation();
  }

  // Whether a week can be chosen or cleared here: a free one, but not the chosen week while it
  // is blocked, which only the bar's cross clears.
  protected open(season: SeasonName, stay: Stay) {
    return stay.price !== null && !(this.blocked() && this.isChosen(season, stay));
  }

  protected keys(event: KeyboardEvent, season: SeasonWeeks, free: boolean) {
    if ((event.key === 'Enter' || event.key === ' ') && !free) {
      event.stopPropagation();
      event.preventDefault();
    }
    const by = { PageUp: -1, PageDown: 1 }[event.key];
    if (!by) return;
    event.preventDefault();
    const to = this.month(season) + by;
    if (to >= 0 && to < this.monthsOf(season).length) this.page(season, by);
  }

  // The address keeps the choice. The week's arrival day gives the page its season (ADR 8), so the
  // address names a season only once the visitor has switched away from the week's.
  private keep() {
    const pick = this.chosen();
    replaceQuery(this.location, (params) => {
      if (pick) {
        params.set('arrival', pick.arrival);
        this.season.mark(params);
      } else ['arrival', 'season'].forEach((name) => params.delete(name));
    });
    this.carry();
  }

  // The chosen week for the links to the home page and to this page.
  private carry() {
    const pick = this.chosen();
    this.choice.week.set(
      pick && {
        home: address(this.language, 'home'),
        page: address(this.language, 'apartment', this.slug),
        slug: this.slug,
        arrival: pick.arrival,
      },
    );
  }

  // A change of view fades the new one in; the month and the chosen week stay.
  protected show(name: View) {
    this.choice.show(name);
    afterNextRender(
      {
        write: () => {
          if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
          this.host
            .querySelectorAll('.month[data-current]')
            .forEach((month) =>
              month.animate({ opacity: [0, 1] }, { duration: 250, easing: 'ease-out' }),
            );
        },
      },
      { injector: this.injector },
    );
  }

  // The next or the previous month slides in from its side. At the season's first or last month
  // the button turns off, and the focus goes to the other one. A focused cell's place, or the
  // given day, keeps the focus in the new month.
  protected page(season: SeasonWeeks, by: number, date?: string) {
    const from = this.month(season);
    const box = this.host.querySelector<HTMLElement>(`[data-for=${season.name}] .months`)!;
    const old = box.querySelector<HTMLElement>(`[data-month="${from}"]`)!;
    const cells = (month: Element) => [...month.querySelectorAll<HTMLElement>('[role=gridcell]')];
    const place = cells(old).indexOf(document.activeElement as HTMLElement);
    const before = box.getBoundingClientRect();
    const month = this.monthsOf(season)[from + by];
    this.months.update((months) => ({ ...months, [season.name]: month.key }));
    this.announced.set(month.name);
    afterNextRender(
      {
        write: () => {
          const next = box.querySelector<HTMLElement>(`[data-month="${from + by}"]`)!;
          this.swapMonth(box, old, next, by, before);
          const all = cells(next);
          const cell = date
            ? next.querySelector<HTMLElement>(`[data-date="${date}"]`)
            : all[Math.min(place, all.length - 1)];
          if (place >= 0) cell?.focus({ preventScroll: true });
          const head = box.previousElementSibling!;
          const buttons = [...head.querySelectorAll('button')];
          if (buttons.some((button) => button.disabled && button === document.activeElement))
            buttons.find((button) => !button.disabled)?.focus();
        },
      },
      { injector: this.injector },
    );
  }

  protected slide() {
    const [first, second] = this.weeks!.seasons;
    const to = this.season.current() === first.name ? second : first;
    this.direction = to === second ? 1 : -1;
    this.announced.set(`${this.texts.panel.title} ${this.dated(to)}`);
    this.season.switch(to.name);
  }

  // Before the change: the season shown now and its box. After it, the old one is held in
  // view while it leaves.
  private move(to: SeasonName) {
    const direction = this.direction;
    this.direction = 0;
    const box = this.host.querySelector<HTMLElement>('.panel-seasons');
    const old = box?.querySelector<HTMLElement>(`[data-for=${this.season.current()}]`);
    const before = box?.getBoundingClientRect();
    return () => {
      const next = box?.querySelector<HTMLElement>(`[data-for=${to}]`);
      if (box && old && next) this.swapSeason(box, old, next, direction, before!);
    };
  }
}
