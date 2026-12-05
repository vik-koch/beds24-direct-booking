import { createTransport } from 'nodemailer';
import site from './content/generated/site';
import { processWide } from './process-wide';

// Every alert has its row in the table of docs/deploying-a-site.md, "Alerts to the host".

// The standing failures told, by key. Kept in memory, so a restart tells a failure that still
// stands once more.
const standing = processWide('alerts', () => new Map<string, string>());

// To the host, where SMTP_URL and ALERT_TO are set, from the SMTP login where it is an address, as
// a mailbox's is, or else from alerts@ the site's host. A mail that cannot be sent, also for a
// malformed SMTP_URL, is logged and not tried again.
const mail = (message: string) => {
  const url = process.env['SMTP_URL'];
  const to = process.env['ALERT_TO'];
  if (!url || !to) return;
  void Promise.resolve()
    .then(() => {
      const login = decodeURIComponent(new URL(url).username);
      return createTransport(url).sendMail({
        from: login.includes('@') ? login : `alerts@${new URL(site.url).hostname}`,
        to,
        subject: message.split('\n')[0],
        text: `${message}\n\nSent by ${site.url}\n`,
      });
    })
    .catch((error: unknown) =>
      console.error(`An alert to the host was not sent: ${(error as Error).message}`),
    );
};

// A message is mailed; `detail` is only logged: a booking's IDs, which can be traced to its guest,
// and the error at hand.
const log = (message: string, detail?: string) => (detail ? `${message}\n${detail}` : message);

// A failure the host settles by hand and the site cannot follow: logged and mailed each time it
// happens.
export function alert(message: string, detail?: string) {
  console.error(log(message, detail));
  mail(message);
}

// A failure that stands until the site sees it end, `problem` null once it has: logged and mailed
// when it begins or changes, and `ended` when it ends. A change of `detail` is none.
export function alertState(key: string, problem: string | null, ended: string, detail?: string) {
  if (problem === (standing.get(key) ?? null)) return;
  if (problem) standing.set(key, problem);
  else standing.delete(key);
  (problem ? console.error : console.log)(log(problem ?? ended, detail));
  mail(problem ?? ended);
}
