import { isIPv6 } from 'node:net';

const hour = 36e5;
// The times of each budget's counted requests per client, kept in memory for an hour.
const counts = new Map<string, number[]>();
const forget = () => {
  for (const [key, times] of counts) {
    const recent = times.filter((time) => Date.now() - time < hour);
    if (recent.length) counts.set(key, recent);
    else counts.delete(key);
  }
};

// A client by its address; by its /64 for IPv6, as one connection is given a whole /64. One that
// carries an IPv4 address, as ::ffff:192.0.2.1 does, is that address's alone.
export const clientOf = (ip = '') => {
  if (!isIPv6(ip) || ip.includes('.')) return ip;
  const [head, tail] = ip.split('::').map((part) => (part ? part.split(':') : []));
  const groups = tail
    ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail]
    : head;
  return `${groups.slice(0, 4).join(':')}::/64`;
};

// Counts a request against the client's `limit` an hour of the budget: null when it is spent,
// or else what takes this count back.
export const counted = (budget: string, client: string, limit: number) => {
  forget();
  const key = `${budget} ${client}`;
  const recent = counts.get(key) ?? [];
  if (recent.length >= limit) return null;
  const time = Date.now();
  counts.set(key, [...recent, time]);
  // Each time is forgotten an hour after it, also where no request comes after it.
  setTimeout(forget, hour + 1000).unref();
  return () => {
    const times = counts.get(key) ?? [];
    if (times.includes(time)) times.splice(times.indexOf(time), 1);
  };
};
