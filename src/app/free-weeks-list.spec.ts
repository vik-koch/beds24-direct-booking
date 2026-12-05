import { TestBed } from '@angular/core/testing';
import site from '../content/generated/site';
import texts from '../content/generated/texts.en';
import { FreeWeeksList } from './free-weeks-list';
import { LANGUAGE, TEXTS } from './texts';

describe('FreeWeeksList', () => {
  // The demo's summer runs from 1 April to 31 August, its main weeks from 1 May to 31 July.
  const summer = async (prices: Record<string, number | null>, more = texts.weeks.more) => {
    TestBed.configureTestingModule({
      providers: [
        { provide: TEXTS, useValue: { ...texts, weeks: { ...texts.weeks, more } } },
        { provide: LANGUAGE, useValue: site.languages.find(({ code }) => code === 'en') },
      ],
    });
    const fixture = TestBed.createComponent(FreeWeeksList);
    fixture.componentRef.setInput('weeks', {
      apartments: [{ slug: 'one', name: 'One', guests: 2, size: 30 }],
      capacities: { one: { maxPeople: 2, asksChildren: false } },
      currency: 'EUR',
      tax: null,
      seasons: [
        {
          name: 'summer',
          years: '2027',
          start: '2027-04-01',
          end: '2027-08-31',
          state: 'open',
          weeks: Object.entries(prices).map(([arrival, price]) => ({
            arrival,
            departure: arrival,
            prices: [price],
          })),
        },
      ],
    });
    await fixture.whenStable();
    const element: HTMLElement = fixture.nativeElement;
    const rows = () =>
      [...element.querySelectorAll('[role=rowheader]')].map((row) =>
        row.getAttribute('aria-label')!.split('–')[0].trim().replace(/\s+/g, ' '),
      );
    const buttons = () => [...element.querySelectorAll<HTMLButtonElement>('.weeks-more button')];
    return { fixture, rows, buttons };
  };
  const weeks = {
    '2027-04-24': 100,
    '2027-05-01': 100,
    '2027-07-31': null,
    '2027-08-07': 100,
    '2027-08-28': 100,
  };

  it('opens a season on its main weeks, with a button to the weeks before and after them', async () => {
    const { fixture, rows, buttons } = await summer(weeks);
    expect(rows()).toEqual(['Saturday 1 May', 'Saturday 31 July']);
    expect(buttons().map((button) => button.textContent?.trim().replace(/\s+/g, ' '))).toEqual([
      'Show weeks in April',
      'Show weeks in August',
    ]);
    buttons()[1].click();
    await fixture.whenStable();
    expect(rows()).toEqual([
      'Saturday 1 May',
      'Saturday 31 July',
      'Saturday 7 August',
      'Saturday 28 August',
    ]);
    expect(buttons().map((button) => button.textContent?.trim().replace(/\s+/g, ' '))).toEqual([
      'Show weeks in April',
    ]);
    const indexes = [...fixture.nativeElement.querySelectorAll('[data-for=summer] [role=row]')].map(
      (row: Element) => row.getAttribute('aria-rowindex'),
    );
    expect(indexes).toEqual(['2', '3', '4', '5', '6']);
  });

  it('keeps a label of one word whole', async () => {
    const { buttons } = await summer(weeks, '{months}');
    expect(buttons().map((button) => button.textContent?.trim())).toEqual(['April', 'August']);
  });

  it('shows every week of a season whose main weeks have none free', async () => {
    const { rows, buttons } = await summer({ ...weeks, '2027-05-01': null });
    expect(rows()).toEqual([
      'Saturday 24 April',
      'Saturday 1 May',
      'Saturday 31 July',
      'Saturday 7 August',
      'Saturday 28 August',
    ]);
    expect(buttons()).toEqual([]);
  });

  it('names a site’s single season without a year when no week is free', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: TEXTS, useValue: texts },
        { provide: LANGUAGE, useValue: site.languages.find(({ code }) => code === 'en') },
      ],
    });
    const fixture = TestBed.createComponent(FreeWeeksList);
    fixture.componentRef.setInput('weeks', {
      apartments: [{ slug: 'one', name: 'One', guests: 2, size: 30 }],
      capacities: { one: { maxPeople: 2, asksChildren: false } },
      currency: 'EUR',
      tax: null,
      seasons: [
        {
          name: 'summer',
          years: null,
          start: '2027-01-01',
          end: '2027-12-31',
          state: 'full',
          weeks: [],
        },
      ],
    });
    await fixture.whenStable();
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('.weeks-empty')?.textContent?.trim()).toBe(
      'No week of Summer is free any more.',
    );
    expect(element.querySelector('h2')?.textContent?.trim()).toBe('Free weeks');
  });
});
