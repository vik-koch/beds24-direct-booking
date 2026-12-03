import { Directive, effect, ElementRef, inject, input, SecurityContext } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';

// Text from HTML, sanitised as [innerHTML] would. Hydration writes [innerHTML] again, which
// replaces the server's nodes and loses what a visitor did in them: the server's stay, only their
// links take the browser's addresses, which may name a season the visitor chose.
@Directive({ selector: '[appHtml]' })
export class Html {
  readonly appHtml = input.required<string | SafeHtml>();

  constructor() {
    const element: Element = inject(ElementRef).nativeElement;
    const sanitizer = inject(DomSanitizer);
    let hydrated = element.hasChildNodes();
    effect(() => {
      const html = sanitizer.sanitize(SecurityContext.HTML, this.appHtml()) ?? '';
      if (!hydrated) {
        element.innerHTML = html;
        return;
      }
      hydrated = false;
      const parsed = element.ownerDocument.createElement('template');
      parsed.innerHTML = html;
      const links = element.querySelectorAll('a[href]');
      parsed.content
        .querySelectorAll('a[href]')
        .forEach((link, i) => links[i]?.setAttribute('href', link.getAttribute('href')!));
    });
  }
}
