import { Component, inject, RESPONSE_INIT } from '@angular/core';
import { Choice } from './choice';
import { Message } from './message';
import { address, LANGUAGE, TEXTS } from './texts';

@Component({
  selector: 'app-not-found',
  imports: [Message],
  template: `
    <app-message icon="lucideSignpost" [title]="texts.notFound.title" [text]="texts.notFound.text">
      <p class="message-ways">
        <a class="button" [href]="choice.link(home)">{{ texts.notFound.home }}</a>
      </p>
    </app-message>
  `,
})
export class NotFound {
  protected readonly texts = inject(TEXTS);
  protected readonly home = address(inject(LANGUAGE), 'home');
  protected readonly choice = inject(Choice);

  constructor() {
    const response = inject(RESPONSE_INIT, { optional: true });
    if (response) response.status = 404;
  }
}
