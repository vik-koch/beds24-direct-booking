import { Directive, effect, ElementRef, inject, input, SecurityContext } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';

// Text from HTML, sanitised as [innerHTML] would. Hydration writes [innerHTML] again, which
// replaces the server's nodes and loses what a visitor did in them: the server's stay.
@Directive({ selector: '[appHtml]' })
export class Html {
  readonly appHtml = input.required<string | SafeHtml>();

  constructor() {
    const element: Element = inject(ElementRef).nativeElement;
    const sanitizer = inject(DomSanitizer);
    let hydrated = element.hasChildNodes();
    effect(() => {
      const html = this.appHtml();
      if (hydrated) hydrated = false;
      else element.innerHTML = sanitizer.sanitize(SecurityContext.HTML, html) ?? '';
    });
  }
}
