import { Component, input, ViewEncapsulation } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCalendarOff,
  lucideCalendarX,
  lucideCheck,
  lucideCircleAlert,
  lucideCircleHelp,
  lucideClock,
  lucideRefreshCw,
  lucideSearchX,
  lucideSignpost,
  lucideUsers,
} from '@ng-icons/lucide';

// A page that carries one message: centred, an icon of its kind above the heading that names it,
// a paid booking's in the accent. What follows the text, a summary or an alert, and the ways on in
// a `.message-ways` block, are the page's own.
@Component({
  selector: 'app-message',
  imports: [NgIcon],
  providers: [
    provideIcons({
      lucideCalendarOff,
      lucideCalendarX,
      lucideCheck,
      lucideCircleAlert,
      lucideCircleHelp,
      lucideClock,
      lucideRefreshCw,
      lucideSearchX,
      lucideSignpost,
      lucideUsers,
    }),
  ],
  host: { class: 'column message' },
  encapsulation: ViewEncapsulation.None,
  template: `
    <span class="message-icon" [attr.data-paid]="paid() ? '' : null"
      ><ng-icon [name]="icon()" aria-hidden="true"
    /></span>
    <h1 class="headline">{{ title() }}</h1>
    <p class="message-text">{{ text() }}</p>
    <ng-content />
  `,
  styles: `
    @layer components {
      .message {
        display: flex;
        flex-direction: column;
        align-items: center;
        max-width: 34rem;
        padding-block: clamp(3rem, 8vh, 6rem) 4rem;
        text-align: center;

        > .summary {
          width: 100%;
          max-width: 24rem;
          margin-top: 2.5rem;
          text-align: start;

          /* Edge to edge, as every card on a phone: past the column's gutter on both sides. */
          @media (width < 22.5rem) {
            width: calc(100% + 2rem);
            max-width: none;
          }
        }

        > [role='alert'] {
          margin-top: 1rem;
        }
      }

      .message-icon {
        display: grid;
        place-items: center;
        width: 4rem;
        height: 4rem;
        margin-bottom: 1.5rem;
        border-radius: 50%;
        background: var(--color-oak);
        font-size: 1.75rem;

        &[data-paid] {
          background: var(--color-accent-soft);
          color: var(--color-accent);
        }
      }

      .message-text {
        margin-top: 1rem;
        color: var(--color-ink-soft);
        text-wrap: pretty;
      }

      .message-ways {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 1rem;
        margin-top: 2rem;
      }
    }
  `,
})
export class Message {
  readonly icon = input.required<string>();
  readonly title = input.required<string>();
  readonly text = input.required<string>();
  readonly paid = input(false);
}
