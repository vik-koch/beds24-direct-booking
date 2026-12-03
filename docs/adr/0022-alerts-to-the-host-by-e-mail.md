# ADR 22: Failures the host must act on reach the host by e-mail

Status: accepted, 2026-12-03. Group: product. Adds a way to ADR 18's decision 6, which hands some
failures to the host through the server's log only.

## Context

Some failures leave the site up while booking stops or a booking needs settling by hand, so the
external uptime check that watches a site does not see them, and the host found them only by reading
the server's log:

- **The refresh token can no longer be renewed:** the site serves its cached listings, but nothing
  can be booked until it has a new token.
- **A property's booking is closed** by a booking question the site cannot ask or by Beds24 booking
  rules that ask for other than the full payment the site takes (ADR 19).
- **ADR 18's decision 6:** a lost answer from Beds24 or Stripe, a mark that may be lost, a
  confirmation not sent, a paid booking whose room has no page.

The host must learn of each without guest data leaving the server, at a few dozen bookings a year.

## Decision

1. **The server mails the host over SMTP,** with `nodemailer`, imported by server code only.
2. **Two settings,** both or none: `SMTP_URL`, a sending service's SMTP address with its user and
   key, and `ALERT_TO`, the host's address. The sender is `alerts@` the host name of the site's
   `url`. Without them the site logs as before and mails nothing, as the demo, development and the
   tests do.
3. **The credential is a send-only key** of a sending service, never a mailbox's password: a mailbox
   holds guest mail, and its password usually opens webmail and IMAP too. The sender is an address
   without a mailbox, on a domain the service signs for.
4. **A mail says what the log says,** in English, not translated: the room, the stay or the
   booking's ID, and what to do. No guest data.
5. **An event is mailed once** (decision 6's cases), however often the log repeats it, as the timer
   does every five minutes. **A failure that stands is mailed when it begins, when its causes change
   and when it ends:** the token Beds24 refuses, and each property's closed booking, checked on
   every refresh. Beds24 failing, as a 5xx or no answer, is not news of the token.
6. **What was mailed is kept in memory.** A restart mails a failure that still stands once more. A
   mail that cannot be sent is logged and not tried again.

## Options

<!-- prettier-ignore -->
| Option | For | Against | Result |
|---|---|---|---|
| E-mail over SMTP | Reaches the host where they already work; names the booking and what to do. | A dependency, a sending service and its credential on the server; the service sees what it sends. | Chosen. |
| A status address the uptime check watches | No new secret or service: the check is already there. | Says only that something is wrong; someone must then read the log for the booking. An event, such as a confirmation not sent, has no state to answer for. | Rejected. |
| A webhook to a push service | One URL, no dependency. | A second place the host must watch, and the URL is a secret too. | Rejected. |
| A flag on the booking in Beds24, mailed by an auto action | The host's own templates and mailbox. | Untried, and it cannot report a token that no longer renews, since the site then cannot write to Beds24. | Rejected. |
| A mailbox's own SMTP login | No new service. | Its password opens the mailbox with its guest mail; some hosts offer no send-only password. | Rejected. |

## What this rests on

- **Verified by the unit tests:** each trigger mails as decided, driven by the simulator where it
  has the failure: the refused refresh token, the closed property, the booking step's lost answer
  and hold without a checkout, the timer's confirmation not sent, mark that may be lost and room
  without a page. Mail goes to a spy on `nodemailer`'s `sendMail`.
- **Verified on the built server** (2026-12-03): with the simulator and `SMTP_URL` on a closed port,
  the demo's closed property makes one try at the first page, logged as not sent, and none at the
  next page.
- **Not tried:** a real sending service. The guide's going-live steps close booking first, which
  sends the first mail: that is the check that it arrives.

## Consequences

- **The sending service is a processor** of the site: a booking ID can be traced to a guest, so the
  site's privacy policy names it.
- **The sender's domain needs DNS records** for the service to sign and send for it.
- **The host's notice of a new booking stays a Beds24 setting,** so that it covers every channel; it
  should fire on the paid booking, not on the hold the site makes before payment.
- **A failure that outlasts the timer's day of tries is not mailed:** a payment Beds24 keeps
  refusing, as for a booking deleted during payment, is logged on each run until the session is a
  day old.
