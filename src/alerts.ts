import { createTransport } from 'nodemailer';
import site from './content/generated/site';

// Every alert has its row in the table of docs/deploying-a-site.md, "Alerts to the host".

// What was told: each event once, and each standing failure while it stands. Kept in memory, so a
// restart tells a failure that still stands once more. Express's bundle and Angular's take the one
// state the first made, as the inventory's cache is (inventory.ts).
interface Told {
  events: Set<string>;
  standing: Map<string, string>;
}
const shared = globalThis as Record<symbol, Told | undefined>;
const { events, standing }: Told = (shared[Symbol.for('alerts')] ??= {
  events: new Set(),
  standing: new Map(),
});

// To the host, where SMTP_URL and ALERT_TO are set, from the SMTP login where it is an address, as
// a mailbox's is, or else from alerts@ the site's host. Only what the log says, never guest data.
// A mail that cannot be sent is logged and not tried again.
const mail = (message: string) => {
  const url = process.env['SMTP_URL'];
  const to = process.env['ALERT_TO'];
  if (!url || !to) return;
  const login = decodeURIComponent(new URL(url).username);
  createTransport(url)
    .sendMail({
      from: login.includes('@') ? login : `alerts@${new URL(site.url).hostname}`,
      to,
      subject: message.split('\n')[0],
      text: `${message}\n\nSent by ${site.url}\n`,
    })
    .catch((error: unknown) =>
      console.error(`An alert to the host was not sent: ${(error as Error).message}`),
    );
};

// A failure the host settles by hand and the site cannot follow, named so that the host finds it
// in Beds24: logged and mailed once.
export function alert(message: string) {
  if (events.has(message)) return;
  events.add(message);
  console.error(message);
  mail(message);
}

// A failure that stands until the site sees it end, `problem` null once it has: logged and mailed
// when it begins or changes, and `ended` when it ends. `detail`, such as the error at hand, is told
// with it but is no change.
export function alertState(key: string, problem: string | null, ended: string, detail?: string) {
  if (problem === (standing.get(key) ?? null)) return;
  if (problem) standing.set(key, problem);
  else standing.delete(key);
  const message = problem ? problem + (detail ? `\n${detail}` : '') : ended;
  (problem ? console.error : console.log)(message);
  mail(message);
}
