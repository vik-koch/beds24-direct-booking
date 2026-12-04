import { Component, inject, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideSparkles } from '@ng-icons/lucide';
import { srcset, type Shown } from '../content/names';
import { Files } from './files';
import { LANGUAGE, TEXTS } from './texts';

// A place's pictures in the frame that holds them, each fetched and shown in its season only, and a
// generated one's label on it. An eager place's picture for both seasons loads at once; a season's
// own waits for its layout, which the hidden one does not have.
@Component({
  selector: 'app-season-pictures',
  imports: [Files, NgIcon],
  providers: [provideIcons({ lucideSparkles })],
  template: `
    @for (shown of place(); track $index) {
      @let picture = shown.picture;
      <img
        class="season-picture"
        [attr.data-for]="shown.season"
        [appFiles]="{ sizes: widths(), srcset: srcset(picture), src: picture.sources[0].url }"
        [width]="picture.width"
        [height]="picture.height"
        [alt]="picture.alt[language.code]"
        [attr.loading]="eager() && !shown.season ? null : 'lazy'"
      />
      @if (picture.generated) {
        <span class="ai-label season-picture" [attr.data-for]="shown.season"
          ><ng-icon name="lucideSparkles" aria-hidden="true" />{{ texts.apartment.generated }}</span
        >
      }
    }
  `,
  styles: `
    :host {
      display: contents;
    }
  `,
})
export class SeasonPictures {
  readonly place = input.required<Shown[]>();
  // The pictures' sizes attribute: not named so, which a component's tag would carry as well.
  readonly widths = input.required<string>();
  readonly eager = input(false);
  protected readonly language = inject(LANGUAGE);
  protected readonly texts = inject(TEXTS);
  protected readonly srcset = srcset;
}
