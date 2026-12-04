import { clientOf, counted } from './limit';

describe('the request limits', () => {
  it('counts an IPv6 client by its /64, and any other by its address', () => {
    expect(clientOf('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64');
    expect(clientOf('2001:db8:1:2::9')).toBe('2001:db8:1:2::/64');
    expect(clientOf('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(clientOf('::1:2:3:4:5:6')).toBe('0:0:1:2::/64');
    expect(clientOf('::ffff:192.0.2.1')).toBe('::ffff:192.0.2.1');
    expect(clientOf('192.0.2.1')).toBe('192.0.2.1');
  });

  it('keeps each budget and client apart, and frees them an hour after', () => {
    vi.useFakeTimers();
    for (let i = 0; i < 2; i++) expect(counted('a', 'x', 2)).toBeTruthy();
    expect(counted('a', 'x', 2)).toBeNull();
    expect(counted('a', 'y', 2)).toBeTruthy();
    expect(counted('b', 'x', 2)).toBeTruthy();
    vi.advanceTimersByTime(36e5);
    expect(counted('a', 'x', 2)).toBeTruthy();
    vi.useRealTimers();
  });

  it('takes back its own count, not a later one', () => {
    vi.useFakeTimers();
    const first = counted('c', 'x', 2)!;
    vi.advanceTimersByTime(30 * 6e4);
    expect(counted('c', 'x', 2)).toBeTruthy();
    first();
    vi.advanceTimersByTime(31 * 6e4);
    expect(counted('c', 'x', 1)).toBeNull();
    vi.useRealTimers();
  });
});
