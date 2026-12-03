import { createTransport } from 'nodemailer';
import site from './content/generated/site';

// What was mailed: each event's message once, and each standing failure while it stands. Kept in
// memory, so a restart mails a failure that still stands once more. Express's bundle and
// Angular's take the one state the first made, as the inventory's cache is (inventory.ts).
interface Mailed {
  events: Set<string>;
  standing: Map<string, string>;
}
const shared = globalThis as Record<symbol, Mailed | undefined>;
const { events, standing }: Mailed = (shared[Symbol.for('alerts')] ??= {
  events: new Set(),
  standing: new Map(),
});

// To the host, where SMTP_URL and ALERT_TO are set: only what the log says, never guest data. A
// mail that cannot be sent is logged and not tried again.
const mail = (message: string) => {
  const url = process.env['SMTP_URL'];
  const to = process.env['ALERT_TO'];
  if (!url || !to) return;
  createTransport(url)
    .sendMail({
      from: `alerts@${new URL(site.url).hostname}`,
      to,
      subject: message.split('\n')[0],
      text: `${message}\n\nSent by ${site.url}\n`,
    })
    .catch((error: unknown) =>
      console.error(`An alert to the host was not sent: ${(error as Error).message}`),
    );
};

// A failure the host settles by hand, named so that the host finds it in Beds24: logged each time
// it is met, mailed once.
export function alert(message: string) {
  console.error(message);
  if (events.has(message)) return;
  events.add(message);
  mail(message);
}

// A failure that stands until it ends, `problem` null once it has: mailed when it begins or
// changes, and `ended` when it ends. The log is written where it is found.
export function alertState(key: string, problem: string | null, ended: string) {
  if (problem === (standing.get(key) ?? null)) return;
  if (problem) standing.set(key, problem);
  else standing.delete(key);
  mail(problem ?? ended);
}
