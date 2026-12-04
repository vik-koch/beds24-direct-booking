import { clientOf, counted, uncount } from './limit';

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
    for (let i = 0; i < 2; i++) expect(counted('a', 'x', 2)).toBe(true);
    expect(counted('a', 'x', 2)).toBe(false);
    expect(counted('a', 'y', 2)).toBe(true);
    expect(counted('b', 'x', 2)).toBe(true);
    vi.advanceTimersByTime(36e5);
    expect(counted('a', 'x', 2)).toBe(true);
    vi.useRealTimers();
  });

  it('takes back the last count', () => {
    expect(counted('c', 'x', 1)).toBe(true);
    uncount('c', 'x');
    expect(counted('c', 'x', 1)).toBe(true);
    expect(counted('c', 'x', 1)).toBe(false);
  });
});
