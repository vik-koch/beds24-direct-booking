import { localeOf, minorUnits } from './stripe';

describe('a Checkout Session', () => {
  it("is in the page's language where Checkout speaks it, its region's variant first", () => {
    expect(localeOf('en-GB')).toBe('en-GB');
    expect(localeOf('de-AT')).toBe('de');
    expect(localeOf('it')).toBe('it');
    expect(localeOf('uk-UA')).toBe('auto');
  });

  it("takes amounts in the currency's smallest unit", () => {
    expect(minorUnits(1374.5, 'EUR')).toBe(137_450);
    expect(minorUnits(10_000, 'JPY')).toBe(10_000);
  });
});
