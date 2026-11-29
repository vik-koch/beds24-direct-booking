import { afterNextRender, Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleCheck, lucideClock } from '@ng-icons/lucide';
import { forgetTab } from './answers';
import type { Booked } from './booked';
import { Choice } from './choice';
import { Summary } from './summary';
import { address, fill, LANGUAGE, TEXTS } from './texts';

// Where Stripe Checkout returns the guest: the booking paid, with its stay, once the server has
// proven the payment; otherwise what can be said without details.
@Component({
  selector: 'app-confirmation',
  imports: [NgIcon, Summary],
  providers: [provideIcons({ lucideCircleCheck, lucideClock })],
  template: `
    <div class="column pt-(--space-section)">
      <div class="confirmation">
        <div class="confirmation-text">
          @if (booked) {
            <ng-icon
              [name]="booked.recorded ? 'lucideCircleCheck' : 'lucideClock'"
              aria-hidden="true"
            />
          }
          <h1 class="headline">{{ title }}</h1>
          <p class="text-ink-soft mt-6">{{ text }}</p>
        </div>
        @if (booked) {
          <app-summary
            [slug]="booked.slug"
            [arrival]="booked.arrival"
            [adults]="booked.adults"
            [children]="booked.children"
            [asksChildren]="booked.listing?.asksChildren ?? true"
            [listing]="booked.listing"
            [currency]="booked.currency"
            [lines]="[{ label: texts.confirmation.paid, amount: booked.amount }]"
          >
            <p class="booking-number">
              {{ fill(texts.confirmation.number, { number: booked.booking }) }}
            </p>
          </app-summary>
        }
        <p class="confirmation-home">
          <a class="button" [href]="choice.link(home)">{{ texts.confirmation.home }}</a>
        </p>
      </div>
    </div>
  `,
  styles: `
    @layer components {
      /* The text, the stay and the way home, one below the other; from 64rem the stay beside the
         others, as on the booking step. */
      .confirmation {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 2.5rem;

        @media (min-width: 64rem) {
          grid-template-columns: minmax(0, 1fr) 24rem;
          grid-template-rows: auto 1fr;
          column-gap: 3rem;

          .summary {
            grid-column: 2;
            grid-row: 1 / span 2;
          }
        }
      }

      .confirmation-text {
        max-width: 36rem;

        ng-icon {
          --ng-icon__size: 2.5rem;
          --ng-icon__color: var(--color-accent);
          margin-bottom: 1rem;
        }
      }

      .booking-number {
        margin-top: 1rem;
        color: var(--color-ink-soft);
        font-size: 0.875rem;
      }
    }
  `,
})
export class Confirmation {
  protected readonly texts = inject(TEXTS);
  protected readonly fill = fill;
  protected readonly choice = inject(Choice);
  protected readonly home = address(inject(LANGUAGE), 'home');
  private readonly answer: Booked | 'unknown' | null =
    inject(ActivatedRoute).snapshot.data['booked'];
  protected readonly booked = typeof this.answer === 'object' ? this.answer : null;
  protected readonly title: string;
  protected readonly text: string;

  constructor() {
    const { confirmation } = this.texts;
    const shown = this.booked && confirmation[this.booked.recorded ? 'confirmed' : 'pending'];
    this.title = shown?.title ?? this.texts.pages.confirmation;
    this.text =
      shown?.text ?? (this.answer === 'unknown' ? confirmation.unknown : confirmation.unreachable);
    // The answers kept for the booking step are of no more use once a booking is paid.
    if (this.booked) afterNextRender(forgetTab);
  }
}
