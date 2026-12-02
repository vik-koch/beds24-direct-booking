import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import { form, FormField, FormRoot, validate } from '@angular/forms/signals';
import { ActivatedRoute } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCalendar, lucideChevronDown, lucideClock } from '@ng-icons/lucide';
import { HlmCheckbox } from '@spartan-ng/helm/checkbox';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmTextarea } from '@spartan-ng/helm/textarea';
import type { Listing } from '../beds24/client';
import type { Question } from '../beds24/questions';
import type { Capacity, FreeWeeks } from '../beds24/weeks';
import site from '../content/generated/site';
import type { Texts } from '../content/schema';
import {
  answerRules,
  countries,
  guestFields,
  inputOf,
  keepInTab,
  keptInTab,
  keptKey,
  phoneExample,
  restored,
  restoreScript,
  type Answers,
} from './answers';
import { Choice, seasonOf, taxed, taxFor, tooSmall, type Group } from './choice';
import { Message } from './message';
import { heading } from './shell';
import { Summary } from './summary';
import { address, count, fill, isDay, LANGUAGE, TEXTS } from './texts';

// A date and a time are short: each takes half a row.
const pickerIcons: Record<string, string> = { date: 'lucideCalendar', time: 'lucideClock' };

const pairs = [
  ['firstName', 'lastName'],
  ['email', 'phone'],
  ['email', 'mobile'],
  ['phone', 'mobile'],
  ['postcode', 'city'],
];

// The booking step: the stay from the address, checked against the apartment's weeks and limits,
// and the form that asks what the property's booking questions in Beds24 ask (ADR 19).
@Component({
  selector: 'app-book',
  imports: [
    NgIcon,
    Message,
    Summary,
    FormRoot,
    FormField,
    HlmFieldImports,
    HlmInput,
    HlmTextarea,
    HlmCheckbox,
  ],
  providers: [provideIcons({ lucideCalendar, lucideChevronDown, lucideClock })],
  template: `
    @if (problem) {
      <app-message [icon]="problem.icon" [title]="problem.title" [text]="problem.text">
        @if (retry()) {
          <p class="spartan-field-error" role="alert">{{ failed }}</p>
        }
        <p class="message-ways">
          @if (retry(); as retry) {
            <a class="button" [href]="retry">{{ texts.book.retry }}</a>
          }
          <a class="text-button" [href]="choice.link(back)">{{
            fill(texts.book.back, { apartment: name })
          }}</a>
        </p>
      </app-message>
    } @else {
      <div class="column apartment pt-(--space-title)">
        <h1 class="headline">{{ heading }}</h1>
        @if (failed) {
          <!-- An error's look, as the fields' own. -->
          <p class="spartan-field-error mt-6" role="alert">{{ failed }}</p>
        }
        <!-- One form for the answers and the summary, whose button sends it. -->
        <form #element class="booking-step side-columns" method="post" [formRoot]="answers">
          <div class="answers">
            @for (question of questions; track question.key) {
              @let field = answers[question.key];
              @let id = 'answer-' + question.key;
              @let label = labelOf(question);
              @let error = field().errors()[0]?.message;
              @let kind = inputOf(question);
              @if (kind === 'checkbox') {
                <div hlmField orientation="horizontal" [class.half]="halves.has(question.key)">
                  <!-- Its error is on the box, which brain's checkbox does not link itself. -->
                  <hlm-checkbox
                    [inputId]="id"
                    [formField]="$any(field)"
                    [aria-describedby]="error ? id + '-error' : null"
                  />
                  <!-- Brain's box is a button, which a form does not send: its answer, as Beds24
                       keeps a ticked one. -->
                  <input
                    type="hidden"
                    [name]="'answers.' + question.key"
                    [value]="field().value() ? '1' : ''"
                  />
                  <label hlmFieldLabel [for]="id"
                    >{{ label }}
                    @if (!question.required) {
                      <span class="optional">{{ ' (' + texts.book.optional + ')' }}</span>
                    }
                  </label>
                  <hlm-field-error [id]="id + '-error'">{{ error }}</hlm-field-error>
                </div>
              } @else {
                <div
                  hlmField
                  [class.half]="halves.has(question.key) || kind in pickerIcons"
                  [class.pair]="pairs.includes(question.key)"
                >
                  <label hlmFieldLabel [for]="id"
                    >{{ label }}
                    @if (!question.required) {
                      <span class="optional">{{ ' (' + texts.book.optional + ')' }}</span>
                    }
                  </label>
                  @switch (kind) {
                    @case ('select') {
                      <div class="spartan-control">
                        <select
                          hlmInput
                          [id]="id"
                          [formField]="$any(field)"
                          [attr.autocomplete]="autocompleteOf(question)"
                          [attr.aria-required]="question.required || null"
                        >
                          <option value="">{{ texts.book.choose }}</option>
                          @for (choice of optionsOf(question); track choice.value) {
                            <option [value]="choice.value">{{ choice.text }}</option>
                          }
                        </select>
                        <ng-icon name="lucideChevronDown" aria-hidden="true" />
                      </div>
                    }
                    @case ('textarea') {
                      <textarea
                        hlmTextarea
                        [id]="id"
                        [formField]="$any(field)"
                        [attr.autocomplete]="autocompleteOf(question)"
                        [attr.aria-required]="question.required || null"
                      ></textarea>
                    }
                    @default {
                      @let icon = pickerIcons[kind];
                      <div [class.spartan-control]="icon">
                        <input
                          hlmInput
                          class="w-full"
                          [id]="id"
                          [type]="kind"
                          [formField]="$any(field)"
                          [attr.autocomplete]="autocompleteOf(question)"
                          [attr.aria-required]="question.required || null"
                          [attr.placeholder]="kind === 'tel' ? example() : null"
                        />
                        @if (icon) {
                          <ng-icon [name]="icon" aria-hidden="true" />
                        }
                      </div>
                    }
                  }
                  <hlm-field-error [id]="id + '-error'">{{ error }}</hlm-field-error>
                </div>
              }
            }
          </div>
          <app-summary
            [slug]="slug"
            [arrival]="arrival"
            [adults]="choice.adults()"
            [ages]="choice.ages()"
            [asksChildren]="limits?.asksChildren ?? true"
            [listing]="listing"
            [currency]="weeks!.currency"
            [lines]="lines"
          >
            @let terms = texts.book.terms.text.split('{link}');
            <p class="terms">
              {{ terms[0]
              }}<a [href]="choice.link(texts.book.terms.link.href)">{{
                texts.book.terms.link.text
              }}</a
              >{{ terms[1] }}
            </p>
            <!-- Enter in a field presses it too. -->
            <button type="submit" class="button wide" (click)="pressed.set(true)">
              {{ texts.book.submit }}
            </button>
            <a class="text-button below-button" [href]="choice.link(back)">{{
              fill(texts.book.back, { apartment: name })
            }}</a>
          </app-summary>
          <input type="hidden" name="attempt" [value]="kept.attempt" />
        </form>
      </div>
    }
  `,
  // A field pressed with a pointer shows no focus ring, as a button does not; Tab brings it back.
  // Set at once, not on the next render, which would show the ring for a frame.
  host: {
    '(pointerdown)': '$any($event.currentTarget).toggleAttribute("data-pointer", true)',
    '(keydown.tab)': '$any($event.currentTarget).removeAttribute("data-pointer")',
    '(keydown.shift.tab)': '$any($event.currentTarget).removeAttribute("data-pointer")',
  },
  styles: `
    @layer components {
      /* As on the apartment's page, the summary beside the form from 64rem, where it stays in view
         if the screen is tall enough; below, it ends the form with its button. 1.25rem below the
         title, so that it stands level with the apartment page's panel. */
      .booking-step {
        row-gap: 2.5rem;
        margin-top: 1.25rem;

        @media (min-width: 64rem) {
          align-items: start;

          .summary {
            grid-column: 2;
            grid-row: 1;
          }

          @media (min-height: 52rem) {
            .summary {
              position: sticky;
              top: 5.5rem;
            }
          }
        }
      }

      /* Two fields share a row where they are a pair, or short, from 40rem, where the form's column
         is at least 29rem wide, also beside the summary. */
      .answers {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 1.25rem 1rem;

        > * {
          grid-column: 1 / -1;
        }

        h2 {
          margin: 0;
        }

        @media (min-width: 40rem) {
          grid-template-columns: repeat(2, minmax(0, 1fr));

          > .half {
            grid-column: auto;
          }

          > .pair {
            grid-column-start: 1;
          }

          /* A tick box beside a field stands level with the field, below its label. */
          > .half[orientation='horizontal'] {
            align-self: start;
            padding-top: calc(1lh + 0.375rem + (var(--size-control) - 1lh) / 2);
          }
        }
      }

      /* Its own flex item in the label, which would drop its leading space. */
      .optional {
        color: var(--color-ink-soft);
        white-space: pre-wrap;
      }

      .terms {
        margin-top: 1rem;
        color: var(--color-ink-soft);
        font-size: 0.875rem;
      }
    }
  `,
})
export class Book {
  protected readonly texts = inject(TEXTS);
  protected readonly fill = fill;
  protected readonly inputOf = inputOf;
  protected readonly pickerIcons = pickerIcons;
  protected readonly language = inject(LANGUAGE);
  protected readonly choice = inject(Choice);
  private readonly route = inject(ActivatedRoute).snapshot;
  protected readonly heading = heading(this.texts, this.route);
  protected readonly slug: string = this.route.params['slug'];
  protected readonly name = site.apartments.find(({ slug }) => slug === this.slug)!.name;
  private readonly count = count(this.language.tag);

  protected readonly weeks: FreeWeeks | null = this.route.data['weeks'];
  protected readonly limits = this.weeks?.capacities[this.slug];
  protected readonly questions: Question[] = this.route.data['questions'] ?? [];
  protected readonly listing: Listing | null = this.route.data['listing'];
  // Fields that share a row when Beds24 asks them one after the other, the first starting it: a
  // pair, or a short field and a tick box.
  protected readonly pairs = this.questions.flatMap((question, index) => {
    const next = this.questions[index + 1];
    return next &&
      (pairs.some(([a, b]) => question.key === a && next.key === b) ||
        (inputOf(question) in pickerIcons && inputOf(next) === 'checkbox'))
      ? [question.key]
      : [];
  });
  protected readonly halves = new Set(
    this.pairs.flatMap((key) => [
      key,
      this.questions[this.questions.findIndex((q) => q.key === key) + 1].key,
    ]),
  );
  protected readonly arrival = this.route.queryParamMap.get('arrival') ?? '';
  // What the server says of a post that booked nothing; a week taken meanwhile replaces the form.
  private readonly returned = this.route.queryParamMap.get('problem') ?? '';
  protected readonly failed = Object.hasOwn(this.texts.book.failed, this.returned)
    ? this.texts.book.failed[this.returned as keyof Texts['book']['failed']]
    : null;
  private readonly price: number;
  protected readonly lines: { label: string; amount: number }[];
  protected readonly problem: { kind: string; icon: string; title: string; text: string } | null;
  protected readonly back: string;

  private readonly element = viewChild<ElementRef<HTMLFormElement>>('element');
  protected readonly pressed = signal(false);
  // The way back to try again, where it failed for a week this tab holds.
  protected readonly retry = signal<string | null>(null);
  private readonly countryNames = new Intl.DisplayNames(this.language.tag, { type: 'region' });
  // The countries by their names in the page's language, the value Beds24's code.
  private readonly countryOptions = countries
    .map((value) => ({ value, text: this.countryNames.of(value) ?? value }))
    .sort((a, b) => a.text.localeCompare(b.text, this.language.tag));
  // The tab's answers to this apartment's questions, as sent before, and its attempt.
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly document = inject(DOCUMENT);
  protected readonly kept = keptInTab(this.browser);
  protected readonly answers = form(
    signal<Answers>(restored(this.questions, this.kept.answers)),
    // The answers are checked once the button is pressed, then as the guest types. An error shown
    // on leaving a field would push the button down under a pointer pressing it, and the press
    // would be lost.
    (path) => {
      const rules = answerRules(this.questions, this.texts, this.language);
      for (const { key } of this.questions)
        validate(path[key], ({ value, valueOf }) => {
          const message = this.pressed() && rules[key](value(), valueOf(path));
          return message ? { kind: 'answer', message } : null;
        });
    },
    {
      name: 'answers',
      submission: {
        // The server books the week and sends the guest on to pay.
        action: async () => {
          this.kept.posted = `${this.slug} ${this.arrival}`;
          delete this.kept.tried;
          keepInTab(this.kept);
          this.element()!.nativeElement.submit();
          return undefined;
        },
        onInvalid: (answers) => answers().errorSummary()[0]?.fieldTree().focusBoundControl(),
      },
    },
  );

  // The phone fields' example, in the guest's chosen country.
  protected readonly example = computed(() =>
    phoneExample(this.answers().value(), this.language.tag),
  );

  constructor() {
    const { limits } = this;
    const group = this.choice.group();
    const season = this.weeks && seasonOf(this.weeks, this.arrival);
    const valid = this.weeks ? !!season : isDay(this.arrival);
    this.price =
      season?.weeks.find(({ arrival }) => arrival === this.arrival)?.prices[0] ?? Number.NaN;
    const tax = this.weeks?.tax && limits ? taxFor(this.weeks.tax, taxed(limits, group)) : null;
    this.lines = [
      { label: this.texts.book.rent, amount: this.price },
      ...(tax === null ? [] : [{ label: this.texts.book.tax, amount: tax }]),
      { label: this.texts.panel.total, amount: this.price + (tax ?? 0) },
    ];
    this.problem = this.problemOf(valid, limits, group);
    if (this.browser) this.keep();
    else
      // The kept answers, in the fields before the page is painted.
      this.document.body.appendChild(
        Object.assign(this.document.createElement('script'), {
          textContent: restoreScript(
            this.questions.map((question) => [
              `answer-${question.key}`,
              keptKey(question),
              inputOf(question) === 'checkbox',
            ]),
          ),
        }),
      );
    // The apartment's panel shows the week chosen, as blocked where it is no longer free.
    const page = address(this.language, 'apartment', this.slug);
    // Its season is the one shown when it is followed.
    this.back = `${page}${valid ? `?arrival=${this.arrival}` : ''}#booking`;
  }

  // Every change is kept for the tab. A week this tab's last post holds, which the page shows as
  // taken, is freed by the way back from Stripe Checkout: at once, or by the guest's retry where
  // that way back failed.
  private keep() {
    effect(() => {
      const value = this.answers().value();
      for (const question of this.questions)
        this.kept.answers[keptKey(question)] = value[question.key];
      keepInTab(this.kept);
    });
    if (this.kept.posted !== `${this.slug} ${this.arrival}`) return;
    // A post answered with a problem holds nothing, unless it is the way back that failed.
    if (this.returned && this.returned !== 'busy') {
      delete this.kept.posted;
      return keepInTab(this.kept);
    }
    if (this.problem?.kind !== 'taken') return;
    const url = new URL(this.document.location.href);
    url.searchParams.delete('problem');
    url.searchParams.set('cancelled', this.kept.attempt);
    if (this.returned) return void afterNextRender(() => this.retry.set(url.pathname + url.search));
    // Once on its own, so that a hold of someone else's, of which there is nothing to free, does
    // not send the step round again; the hold stays the tab's for a retry.
    if (this.kept.tried === this.kept.posted) return;
    this.kept.tried = this.kept.posted;
    keepInTab(this.kept);
    afterNextRender(() => this.document.location.replace(url));
  }

  // Why the stay cannot be booked here, if it cannot. Without Beds24 it goes unchecked, and the
  // form cannot be asked.
  private problemOf(valid: boolean, limits: Capacity | undefined, group: Group) {
    const { book, panel } = this.texts;
    if (!valid) return { kind: 'invalid', icon: 'lucideCalendarOff', ...book.invalid };
    if (!this.weeks || !this.questions.length || !this.weeks.apartments[0].bookable)
      return { kind: 'unavailable', icon: 'lucideCircleAlert', ...book.unavailable };
    if (Number.isNaN(this.price) || this.returned === 'taken')
      return { kind: 'taken', icon: 'lucideCalendarX', ...book.taken };
    if (group.ages.includes(null))
      return {
        kind: 'age',
        icon: 'lucideCircleHelp',
        title: book.ageMissing,
        text: panel.age.missing,
      };
    const small = limits && tooSmall(this.texts, this.language.tag, limits, this.slug, group);
    return small ? { kind: 'small', icon: 'lucideUsers', title: small, text: book.tooSmall } : null;
  }

  protected labelOf(question: Question) {
    const label =
      'type' in question
        ? question.label[this.language.code]
        : this.texts.book.fields[question.key]!.label;
    return label;
  }

  protected autocompleteOf(question: Question) {
    return 'type' in question ? 'off' : guestFields[question.key].autocomplete;
  }

  protected choicesOf(question: Question) {
    return ('type' in question && question.choices?.[this.language.code]) || [];
  }

  // A choice's position, or a country.
  protected optionsOf(question: Question) {
    return 'type' in question
      ? this.choicesOf(question).map((text, index) => ({ value: String(index), text }))
      : this.countryOptions;
  }
}
