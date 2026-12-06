import { Location } from '@angular/common';
import { provideLocationMocks, SpyLocation } from '@angular/common/testing';
import { TestBed } from '@angular/core/testing';
import texts from '../content/generated/texts.en';
import { atBest, Choice, fits, groupOf, guestsOf, taxed, tooSmall } from './choice';
import { Season } from './season';

const at = (url: string) => {
  TestBed.configureTestingModule({ providers: [provideLocationMocks()] });
  (TestBed.inject(Location) as SpyLocation).go(url);
  return TestBed.inject(Choice);
};
const twin = { maxPeople: 2, asksChildren: false };
const family = { maxPeople: 6, asksChildren: true };

describe('Choice', () => {
  it('puts the choice into an address of the site, beside its query, and no other', () => {
    const choice = at('/de?adults=3&child=4&child=');
    expect(choice.link('/de/faq?x=1#top')).toBe('/de/faq?x=1&adults=3&child=4&child=#top');
    expect(choice.link('https://example.com/a')).toBe('https://example.com/a');
    expect(choice.link('//example.com/a')).toBe('//example.com/a');
  });

  it('keeps the address as written in a fragment of this page', () => {
    const choice = at('/de?apartment=a&arrival=2027-01-02&adults=3');
    expect(choice.link('/de#weeks')).toBe('/de?apartment=a&arrival=2027-01-02&adults=3#weeks');
    expect(choice.link('/de/a#x')).toBe('/de/a?adults=3#x');
    expect(choice.link('/de?x=1#weeks')).toBe('/de?x=1&adults=3#weeks');
  });

  it('replaces the guests an address of the site carries', () => {
    expect(at('/de?adults=3').link('/de?child=2&adults=1')).toBe('/de?adults=3');
  });

  it('keeps the rest of an address of the site, a second ? or # included', () => {
    expect(at('/de?adults=3').link('/de/faq?topic=a?b&child=2#x#y')).toBe(
      '/de/faq?topic=a%3Fb&adults=3#x#y',
    );
  });

  it("reads each child's age from 0 to 17, any other value as not yet chosen", () => {
    const query = new URLSearchParams(
      'adults=0&child=0&child=17&child=&child=18&child=1.5&child=x',
    );
    expect(groupOf(query)).toEqual({ adults: 1, ages: [0, 17, null, null, null, null] });
    expect(groupOf(new URLSearchParams('children=2'))).toEqual({ adults: 2, ages: [] });
  });

  // The demo's: a child under 2 is a baby, one comes along, Zirbe takes none and Lärche counts it.
  it('counts a baby among the guests only where the apartment does, and never as taxed', () => {
    const group = { adults: 2, ages: [1, 2, null] };
    expect(guestsOf('ahorn', group)).toBe(4);
    expect(guestsOf('laerche', group)).toBe(5);
    expect(taxed(twin, group)).toBe(4);
    expect(taxed(family, group)).toBe(2);
    expect(fits({ ...family, maxPeople: 4 }, 'ahorn', group)).toBe(true);
    expect(fits({ ...family, maxPeople: 3 }, 'ahorn', group)).toBe(false);
    expect(fits({ ...family, maxPeople: 4 }, 'laerche', group)).toBe(false);
    expect(fits({ ...family, maxPeople: 5 }, 'laerche', group)).toBe(true);
    expect(fits(family, 'laerche', { adults: 2, ages: [0, 1] })).toBe(false);
    expect(fits(twin, 'zirbe', { adults: 2, ages: [0] })).toBe(false);
  });

  it('says why an apartment is too small: too many guests first, then its babies', () => {
    const small = (room: typeof twin, slug: string, adults: number, ages: number[]) =>
      tooSmall(texts, 'en', room, slug, { adults, ages })?.replaceAll('\u00a0', ' ') ?? null;
    expect(small(twin, 'zirbe', 3, [0])).toBe('Too small for 3 guests');
    expect(small(twin, 'zirbe', 2, [0])).toBe('No room for a baby');
    expect(small(family, 'laerche', 2, [0, 1])).toBe('Room for one baby only');
    expect(small(family, 'laerche', 2, [0, 5])).toBe(null);
    expect(small({ ...family, maxPeople: 4 }, 'laerche', 4, [0])).toBe('Too small for 5 guests');
    expect(small({ ...family, maxPeople: 4 }, 'ahorn', 4, [0])).toBe(null);
    // An unset age is a baby while the room takes one.
    expect(atBest('laerche', { adults: 2, ages: [null, null] })).toEqual({
      adults: 2,
      ages: [0, null],
    });
    expect(atBest('zirbe', { adults: 2, ages: [null] })).toEqual({ adults: 2, ages: [null] });
  });

  it('offers as many children as one apartment takes beside the adults, babies included', () => {
    const choice = at('/de?adults=4&child=5&child=3&child=0&child=1');
    choice.limit({ zirbe: twin, ahorn: family });
    expect(choice.maxChildren()).toBe(3);
    expect(choice.ages()).toEqual([5, 3, 0]);
    choice.count(4);
    expect(choice.ages()).toEqual([5, 3, 0]);
    choice.set(2, choice.ages());
    choice.count(5);
    expect(choice.ages()).toEqual([5, 3, 0, null, null]);
    choice.age(3, 7);
    choice.count(4);
    expect(choice.ages()).toEqual([5, 3, 0, 7]);
    // Lärche counts its baby among its six.
    expect(choice.maxChildren()).toBe(5);
    choice.limit({ zirbe: twin, laerche: family });
    expect(choice.maxChildren()).toBe(4);
  });

  it('takes the choice of an address that Back restores', () => {
    const choice = at('/de?adults=3');
    choice.limit({ ahorn: family });
    (TestBed.inject(Location) as SpyLocation).simulateUrlPop('/de?adults=1&child=4&child=');
    expect([choice.adults(), choice.ages()]).toEqual([1, [4, null]]);
  });

  it('takes the view from its cookie, and carries it in no address', () => {
    document.cookie = 'view=calendar; Path=/';
    const choice = at('/de?view=list');
    expect(choice.view()).toBe('calendar');
    expect(choice.link('/de/a')).toBe('/de/a');
    choice.show('list');
    expect(document.cookie).not.toContain('view=');
  });

  it('carries a week to its home and its page, with a season only once switched away', () => {
    const choice = at('/de/a');
    const season = TestBed.inject(Season);
    season.current.set('winter');
    const week = { home: '/de', page: '/de/a', slug: 'a', arrival: '2027-01-02' };
    choice.week.set(week);
    expect(choice.link('/de#weeks')).toBe('/de?apartment=a&arrival=2027-01-02#weeks');
    expect(choice.link('/de/a')).toBe('/de/a?arrival=2027-01-02');
    expect(choice.link('/de/b')).toBe('/de/b');
    season.current.set('summer');
    expect(choice.link('/de/a')).toBe('/de/a?arrival=2027-01-02&season=summer');
  });
});
