import { afterNextRender, Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { forgetTab } from './answers';
import type { Booked } from './booked';
import { Choice } from './choice';
import { Message } from './message';
import { Summary } from './summary';
import { address, fill, LANGUAGE, TEXTS } from './texts';

// Where Stripe Checkout returns the guest: the booking paid, with its stay, once the server has
// proven the payment; otherwise what can be said without details.
@Component({
  selector: 'app-confirmation',
  imports: [Message, Summary],
  template: `
    <app-message [icon]="shown.icon" [title]="shown.title" [text]="shown.text" [paid]="!!booked">
      @if (booked) {
        <app-summary
          [slug]="booked.slug"
          [arrival]="booked.arrival"
          [adults]="booked.adults"
          [ages]="booked.ages"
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
      <p class="message-ways">
        <a class="button" [href]="choice.link(home)">{{ texts.confirmation.home }}</a>
      </p>
    </app-message>
  `,
  styles: `
    @layer components {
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
  private readonly confirmation = this.texts.confirmation;
  protected readonly shown = this.booked
    ? this.booked.recorded
      ? { icon: 'lucideCheck', ...this.confirmation.confirmed }
      : { icon: 'lucideClock', ...this.confirmation.pending }
    : this.answer === 'unknown'
      ? { icon: 'lucideSearchX', ...this.confirmation.unknown }
      : { icon: 'lucideRefreshCw', ...this.confirmation.unreachable };

  constructor() {
    // The answers kept for the booking step are of no more use once a booking is paid.
    if (this.booked) afterNextRender(forgetTab);
  }
}
