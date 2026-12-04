import { Component, computed, inject, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBedDouble, lucideSparkles, lucideSquareDimensions } from '@ng-icons/lucide';
import type { Listing } from '../beds24/client';
import site from '../content/generated/site';
import { placesOf, srcset } from '../content/names';
import { guestsOf, isBaby, type Age } from './choice';
import { Files } from './files';
import { Season } from './season';
import { addDays, count, fill, formatMoney, LANGUAGE, TEXTS } from './texts';

// A stay as a card: the apartment's picture, name and facts, the days with the hours Beds24 sets,
// the guests and the amounts, the last of them the sum. The booking step's summary and the
// confirmation's; what follows the amounts is the page's own.
@Component({
  selector: 'app-summary',
  imports: [NgIcon, Files],
  providers: [provideIcons({ lucideBedDouble, lucideSparkles, lucideSquareDimensions })],
  host: { class: 'summary' },
  template: `
    <div class="summary-picture">
      @for (shown of place(); track $index) {
        @let picture = shown.picture;
        <img
          class="season-picture"
          [attr.data-for]="shown.season"
          [appFiles]="{
            sizes: '(min-width: 64rem) 20rem, (min-width: 40rem) 50vw, 100vw',
            srcset: srcset(picture),
            src: picture.sources[0].url,
          }"
          [width]="picture.width"
          [height]="picture.height"
          [alt]="picture.alt[language.code]"
          loading="lazy"
        />
        @if (picture.generated) {
          <span class="ai-label season-picture" [attr.data-for]="shown.season"
            ><ng-icon name="lucideSparkles" aria-hidden="true" />{{
              texts.apartment.generated
            }}</span
          >
        }
      }
    </div>
    <div class="summary-text">
      <div class="summary-stay">
        <h2>{{ apartment().name }}</h2>
        @if (listing(); as listing) {
          <ul class="facts">
            @if (listing.bedrooms) {
              <li>
                <ng-icon name="lucideBedDouble" aria-hidden="true" />{{
                  count(texts.apartment.bedrooms, listing.bedrooms)
                }}
              </li>
            }
            <li>
              <ng-icon name="lucideSquareDimensions" aria-hidden="true" />{{
                fill(texts.weeks.size.shown, { size: listing.size })
              }}
            </li>
          </ul>
        }
        <dl class="dates card-part">
          @for (end of ends(); track end.label) {
            <div>
              <dt>{{ end.label }}</dt>
              <dd>{{ end.day }}</dd>
              @if (end.time) {
                <dd class="time">{{ end.time }}</dd>
              }
            </div>
          }
          <div class="guests">
            <dt>{{ texts.panel.guests }}</dt>
            <dd>{{ guests() }}</dd>
          </div>
        </dl>
      </div>
      <div class="summary-pay">
        <dl class="total card-part">
          @for (line of lines(); track line.label; let last = $last) {
            <div [class.sum]="last">
              <dt>{{ line.label }}</dt>
              <dd>{{ money(line.amount) }}</dd>
            </div>
          }
        </dl>
        <ng-content />
      </div>
    </div>
  `,
  styles: `
    @layer components {
      :host {
        overflow: clip;
      }

      .summary-picture {
        aspect-ratio: 5 / 2;
        border-radius: 0;
      }

      .summary-text h2 {
        margin: 0;
        line-height: 1.2;
      }

      .facts {
        margin-top: 0.5rem;
      }

      /* Arrival and departure side by side, each its day and its hours; the guests below. */
      .dates {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.75rem 1rem;
        font-size: 0.9375rem;

        dt,
        .time {
          color: var(--color-ink-soft);
        }

        dt + dd {
          font-weight: var(--font-weight-medium);
        }

        .guests {
          grid-column: 1 / -1;

          dd {
            font-weight: var(--font-weight-normal);
          }
        }
      }

      /* Where the card spans a tablet's page: the picture and the stay on the left, the amounts
         and the way on on the right, the button at the card's foot, as the booking panel has. */
      @media (40rem <= width < 64rem) {
        :host {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }

        .summary-text {
          display: contents;
        }

        .summary-stay,
        .summary-pay {
          padding: 1.5rem var(--inset);
        }

        .summary-pay {
          display: flex;
          flex-direction: column;
          grid-area: 1 / 2 / span 2;

          /* What the page adds below, such as the button, goes to the foot. */
          > .total {
            margin: 0 0 auto;
            padding-top: 0;
            border-top: 0;
          }
        }
      }
    }
  `,
})
export class Summary {
  readonly slug = input.required<string>();
  readonly arrival = input.required<string>();
  readonly adults = input.required<number>();
  readonly ages = input.required<Age[]>();
  // Where Beds24 asks for no children, they are guests like the adults.
  readonly asksChildren = input.required<boolean>();
  readonly listing = input.required<Listing | null>();
  readonly currency = input.required<string>();
  readonly lines = input.required<{ label: string; amount: number }[]>();

  protected readonly texts = inject(TEXTS);
  protected readonly language = inject(LANGUAGE);
  protected readonly fill = fill;
  protected readonly srcset = srcset;
  protected readonly count = count(this.language.tag);
  private readonly seasons = inject(Season).names;

  protected readonly apartment = computed(() =>
    site.apartments.find(({ slug }) => slug === this.slug())!,
  );
  // The first place's pictures, of one season each where the gallery has two.
  protected readonly place = computed(() => placesOf(this.apartment().pictures, this.seasons)[0]);
  // The babies named apart.
  protected readonly guests = computed(() => {
    const [adults, ages] = [this.adults(), this.ages()];
    const babies = ages.filter(isBaby).length;
    const { panel, book, weeks } = this.texts;
    const counts: (readonly [{ one: string; other: string }, number])[] = this.asksChildren()
      ? [
          [panel.adults, adults],
          [book.children, ages.length - babies],
        ]
      : [[weeks.guests, guestsOf({ adults, ages })]];
    return new Intl.ListFormat(this.language.tag).format(
      [...counts, [book.babies, babies] as const]
        .filter(([, count]) => count)
        .map(([forms, count]) => this.count(forms, count)),
    );
  });
  protected readonly ends = computed(() => {
    const dates = new Intl.DateTimeFormat(this.language.tag, {
      weekday: 'short',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    const listing = this.listing();
    const { from, until } = listing?.checkIn ?? { from: null, until: null };
    const times = this.texts.book.times;
    return [
      {
        label: this.texts.book.arrival,
        day: dates.format(new Date(this.arrival())),
        time:
          from && until
            ? fill(times.both, { from, until })
            : from
              ? fill(times.from, { from })
              : until
                ? fill(times.until, { until })
                : null,
      },
      {
        label: this.texts.book.departure,
        day: dates.format(new Date(addDays(this.arrival(), 7))),
        time: listing?.checkOut ? fill(times.until, { until: listing.checkOut }) : null,
      },
    ];
  });

  protected money(amount: number) {
    return formatMoney(this.language.tag, this.currency(), amount);
  }
}
