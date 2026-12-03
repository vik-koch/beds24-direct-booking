import { holdOf, localeOf, majorUnits, minorUnits, type Session } from './stripe';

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

describe('a session returned from Checkout', () => {
  const session = (metadata: Record<string, string | undefined>): Session => ({
    id: 'cs_test_1',
    status: 'complete',
    payment_status: 'paid',
    amount_total: 137_450,
    currency: 'eur',
    payment_intent: 'pi_1',
    created: 0,
    expires_at: 0,
    metadata,
    url: null,
  });
  const metadata = {
    booking: '70000001',
    room: '9001012',
    arrival: '2027-06-05',
    adults: '2',
    ages: '[4,0]',
    attempt: 'a1b2c3d4',
    language: 'en',
  };

  it('names the hold the server created it for, and nothing for another', () => {
    expect(holdOf(session(metadata))).toEqual({
      booking: 70_000_001,
      roomId: 9_001_012,
      arrival: '2027-06-05',
      adults: 2,
      ages: [4, 0],
      attempt: 'a1b2c3d4',
      language: 'en',
    });
    expect(holdOf(session({ ...metadata, ages: '[]' }))?.ages).toEqual([]);
    // A session created before the ages were kept.
    const before = { ...metadata, ages: undefined };
    expect(holdOf(session({ ...before, children: '2' }))?.ages).toEqual([null, null]);
    expect(holdOf(session({ ...before, children: '0' }))?.ages).toEqual([]);
    expect(holdOf(session(before))).toBeNull();
    // Another's session on the same account, whatever its metadata.
    for (const ages of ['5, 1', '[5,"x"]', '{}'])
      expect(holdOf(session({ ...metadata, ages }))).toBeNull();
    expect(holdOf(session({ ...before, children: 'x' }))).toBeNull();
    expect(holdOf(session({ booking: '70000001' }))).toBeNull();
  });

  it("gives its amount back in the currency's unit", () => {
    expect(majorUnits(137_450, 'EUR')).toBe(1374.5);
    expect(majorUnits(10_000, 'JPY')).toBe(10_000);
  });
});
