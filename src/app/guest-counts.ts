import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  Directive,
  effect,
  inject,
  input,
  ViewEncapsulation,
} from '@angular/core';
import { BrnFieldA11yService } from '@spartan-ng/brain/field';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { Choice } from './choice';
import { fill, LANGUAGE, TEXTS } from './texts';

// An age's select described by the missing ages' error while it is unset, and no other select.
@Directive({ selector: '[appAgeError]', providers: [BrnFieldA11yService] })
class AgeError {
  readonly appAgeError = input(false);

  constructor() {
    const a11y = inject(BrnFieldA11yService);
    effect(() =>
      this.appAgeError()
        ? a11y.registerDescription('ages-missing')
        : a11y.unregisterDescription('ages-missing'),
    );
  }
}

// The group's adults and children, within what one of the apartments takes, each a pill with
// its label and its count, and after them a pill per child with its age, unset until chosen. On
// the home page above the free weeks (class guest-bar), in an apartment's booking panel, which
// asks for the ages once the visitor goes on without one.
@Component({
  encapsulation: ViewEncapsulation.None,
  selector: 'app-guest-counts',
  imports: [HlmSelectImports, NgTemplateOutlet, AgeError],
  template: `
    <div class="counts">
      <div class="count">
        <label for="adults">{{ texts.panel.adults.label }}</label>
        <hlm-select [value]="choice.adults()" (valueChange)="choice.set($event!, choice.ages())">
          <hlm-select-trigger buttonId="adults" class="w-full justify-end">
            <hlm-select-value />
          </hlm-select-trigger>
          <hlm-select-content *hlmSelectPortal>
            @for (n of range(1, choice.maxAdults()); track n) {
              <hlm-select-item [value]="n">{{ n }}</hlm-select-item>
            }
          </hlm-select-content>
        </hlm-select>
      </div>
      <div class="count">
        <label for="children">{{ texts.panel.children }}</label>
        <hlm-select [value]="choice.ages().length" (valueChange)="choice.count($event!)">
          <hlm-select-trigger buttonId="children" class="w-full justify-end">
            <hlm-select-value />
          </hlm-select-trigger>
          <hlm-select-content *hlmSelectPortal>
            @for (n of range(0, choice.maxChildren()); track n) {
              <hlm-select-item [value]="n">{{ n }}</hlm-select-item>
            }
          </hlm-select-content>
        </hlm-select>
      </div>
      @for (age of choice.ages(); track $index) {
        @let id = 'child-' + ($index + 1);
        @let unset = missing() && age === null;
        <div class="count age" [appAgeError]="unset">
          <label class="sr-only" [for]="id">{{
            fill(texts.panel.age.label, { n: $index + 1 })
          }}</label>
          <hlm-select
            [value]="age"
            [itemToString]="years"
            (valueChange)="choice.age($index, $event ?? null)"
          >
            <hlm-select-trigger [buttonId]="id" class="w-full justify-end" [aria-invalid]="unset">
              <span class="years">
                @if (age === null) {
                  <!-- Where an age's unit starts, and further left where it needs the room. -->
                  <span class="before-unit" aria-hidden="true">
                    @for (part of beforeUnit; track $index) {
                      <span [class]="part.type === 'integer' ? 'number' : 'unit'">{{
                        part.value
                      }}</span>
                    }
                  </span>
                  <span class="placeholder">{{ texts.panel.age.placeholder }}</span>
                } @else {
                  <ng-container [ngTemplateOutlet]="parts" [ngTemplateOutletContext]="{ age }" />
                }
              </span>
            </hlm-select-trigger>
            <hlm-select-content *hlmSelectPortal class="ages">
              @for (n of range(0, 17); track n) {
                <hlm-select-item [value]="n"
                  ><span class="years"
                    ><ng-container
                      [ngTemplateOutlet]="parts"
                      [ngTemplateOutletContext]="{ age: n }" /></span
                ></hlm-select-item>
              }
            </hlm-select-content>
          </hlm-select>
        </div>
      }
    </div>
    <!-- An age's number stands out from its unit, in the order the language writes them. -->
    <ng-template #parts let-age="age">
      @for (part of unit.formatToParts(age); track $index) {
        <span [class]="part.type === 'integer' ? 'number' : 'unit'">{{ part.value }}</span>
      }
    </ng-template>
    @if (missing()) {
      <p class="spartan-field-error ages-missing" id="ages-missing">
        {{ texts.panel.age.missing }}
      </p>
    }
  `,
  styles: `
    @layer components {
      .guest-counts {
        display: block;
      }

      /* Side by side, each as wide as its words and sharing what is left; stacked, as wide as the
         row. */
      .counts {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
      }

      /* The label and the select's count are one pill: the select's button fills it, under the
         label, so a click anywhere opens it and its list is as wide as the pill. */
      .count {
        position: relative;
        display: flex;
        flex: 1 1 auto;
        align-items: center;
        height: var(--size-control-small);
        padding-left: 1rem;
        border: 1px solid var(--color-edge);
        border-radius: var(--radius-control);
        background: var(--color-surface);
        transition: border-color 0.2s;

        &:focus-within {
          border-color: var(--color-accent);
        }

        @media (hover: hover) {
          &:hover {
            border-color: var(--color-accent);
          }
        }

        &:has(:focus-visible) {
          outline: var(--focus-ring);
          outline-offset: 2px;
        }

        label {
          position: relative;
          z-index: 1;
          /* Room for the count and its chevron, which the button draws at the end. */
          margin-right: 3.25rem;
          font-size: 0.9375rem;
          white-space: nowrap;
          pointer-events: none;
        }
      }

      /* A child's age: only its value, at the pill's start, and every pill as wide as the widest
         age, so that choosing one does not move the pills beside it. */
      .count.age {
        flex: none;
        width: 7.25rem;

        .spartan-select-trigger {
          padding-left: 1rem;
        }
      }

      /* The number apart from its unit, in a column of its own, so that the list's ages stand
         under the pill's. */
      .years {
        display: flex;
        flex: 1;
        justify-content: flex-start;
        min-width: 0;
        white-space: nowrap;

        /* As wide as two digits of the font: a zero-height line of them after it, which leaves
           its baseline, by which the trigger aligns, to the number. */
        .number {
          text-align: end;
          font-variant-numeric: tabular-nums;

          &::after {
            content: '00';
            display: block;
            height: 0;
            overflow: hidden;
            visibility: hidden;
          }
        }

        /* A flex row drops the template's spaces, not the language's own. */
        .unit {
          font-weight: var(--font-weight-normal);
          white-space: pre;
        }

        /* It gives way first, and a placeholder longer than the whole pill is cut. */
        .before-unit {
          display: flex;
          flex-shrink: 100;
          min-width: 0;
          overflow: hidden;
          visibility: hidden;
        }

        .placeholder {
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
        }
      }

      /* Every age, each under the pill's, and all of them where the screen is tall enough: the
         item's start padding is the pill's, less the list's own. */
      .spartan-select-content.ages {
        max-height: calc(100dvh - 2rem);

        .spartan-select-item {
          justify-content: flex-start;
          min-height: 1.75rem;
          padding-left: calc(1rem - 0.375rem);
        }
      }

      .count:has([aria-invalid='true']) {
        border-color: var(--color-error);
      }

      .ages-missing {
        margin-top: 0.5rem;
      }

      /* Above the free weeks: white pills of a control's height on the page's ground, without an
         edge, which their label, count and chevron make unneeded (WCAG 1.4.11); from 40rem each as
         wide as its words. */
      .guest-bar {
        margin-bottom: 1rem;

        @media (min-width: 48rem) {
          margin-bottom: 1.5rem;
        }

        .count {
          height: var(--size-control);
          padding-left: 1.25rem;
          border-color: transparent;

          @media (min-width: 40rem) {
            flex: none;
          }
        }
      }

      /* The copied select without its own frame: the pill is it, and the count stands at its end
         (w-full and justify-end, which win over its own utilities). The list's counts stand under
         it, their tick where the chevron is: the item's end padding is the pill's, less the
         list's own. */
      .spartan-select-trigger {
        position: absolute;
        inset: 0;
        gap: 0.25rem;
        padding-right: 0.875rem;
        border-radius: inherit;
        font-size: 0.9375rem;
        font-weight: var(--font-weight-medium);
        cursor: pointer;
      }

      /* It takes the free space, which the chevron's own margin would. */
      .spartan-select-trigger [data-slot='select-value'] {
        flex: 1;
        justify-content: flex-end;
      }

      .spartan-select-item-indicator {
        --ng-icon__size: 1rem;
      }

      .spartan-select-content {
        flex-direction: column;
        max-height: min(18rem, var(--brn-select-content-available-height, 18rem));
        padding: 0.375rem;
        border-radius: var(--radius-menu);
        background: var(--color-surface);
        box-shadow: var(--shadow-card);
      }

      .spartan-select-item {
        justify-content: flex-end;
        min-height: var(--size-control-small);
        padding-right: calc(0.875rem - 0.375rem + 1.25rem);
        border-radius: 0.5rem;
        font-size: 0.9375rem;
        font-weight: var(--font-weight-medium);
        cursor: pointer;

        &[data-highlighted] {
          background: var(--color-ground);
        }
      }

      /* In the row's line, so that it stands on the number's baseline; its margins keep it in the
         row's right padding. */
      .spartan-select-item-indicator {
        margin: 0 -1.25rem 0 0.25rem;
        color: var(--color-accent);
      }
    }
  `,
  host: { class: 'guest-counts' },
})
export class GuestCounts {
  protected readonly choice = inject(Choice);
  protected readonly texts = inject(TEXTS);
  protected readonly fill = fill;
  // The visitor went on, which needs every child's age.
  readonly asked = input(false);
  protected readonly missing = computed(() => this.asked() && this.choice.ages().includes(null));
  protected readonly unit = new Intl.NumberFormat(inject(LANGUAGE).tag, {
    style: 'unit',
    unit: 'year',
    unitDisplay: 'long',
  });
  protected readonly years = (age: number) => this.unit.format(age);
  // What stands before a two-digit age's unit.
  protected readonly beforeUnit = this.unit.formatToParts(10).slice(
    0,
    this.unit.formatToParts(10).findIndex((part) => part.type === 'unit'),
  );

  protected range(from: number, to: number) {
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  }
}
