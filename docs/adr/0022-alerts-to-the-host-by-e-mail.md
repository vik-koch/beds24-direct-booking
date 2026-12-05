# ADR 22: Failures the host must act on reach the host by e-mail

Status: accepted, 2026-12-03. Group: product. Adds a way to ADR 18's decision 6, which hands some
failures to the host through the server's log only.

## Context

Some failures leave the site up while booking stops, a page loses its weeks or prices, or a booking
needs settling by hand, so the external uptime check that watches a site does not see them. The host
found them only by reading the server's log, where some were repeated on every refresh, every run of
the timer or every page:

- **The refresh token can no longer be renewed:** the site serves its cached listings, but nothing
  can be booked until it has a new token.
- **A property's booking is closed** by a booking question the site cannot ask or by Beds24 booking
  rules that ask for other than the full payment the site takes (ADR 19).
- **An apartment's room or its booking page multiplier** cannot be read: the site offers none of its
  weeks, or no prices.
- **ADR 18's decision 6:** a lost answer from Beds24 or Stripe, a payment Beds24 does not record, a
  hold the timer cannot free, a mark that may be lost, a confirmation not sent.

The host must learn of each without guest data leaving the server, at a few dozen bookings a year.

## Decision

1. **The server mails the host over SMTP,** with `nodemailer`, imported by server code only.
2. **Two settings,** both or none: `SMTP_URL`, an SMTP address with its login, and `ALERT_TO`, the
   host's address. The sender is the login where it is an address, as a mailbox's is, and otherwise
   `alerts@` the host name of the site's `url`. Without the settings the site logs and mails nothing
   more, as the demo, development and the tests do.
3. **The login opens no guest mail:** a mailbox of its own for the alerts, or a sending service's
   send-only key, never the login of a mailbox that guests write to. Leaked, either lets someone
   send as the site's domain, and reads no guest's mail.
4. **A mail says what happened and what to do, and names no booking,** in English, not translated.
   Its log line adds what can be traced to a guest, and the error at hand: the booking's ID,
   Stripe's payment ID and amount where a payment is concerned, the room and the stay of a new
   booking. A mail about a room, a property or the token names them, as nothing there leads to a
   guest. Neither holds guest data, nor the Checkout session's ID, which opens the confirmation
   page.
5. **A failure the site can see end stands under a key** and is logged and mailed when it begins,
   when its message changes and when it ends: the refresh token Beds24 refuses with 401, a
   property's closed booking, an apartment's room or multiplier, a payment Beds24 has not recorded,
   a hold Beds24 has not cancelled, a mark not written. The error at hand is told with it, and is no
   change of its own. **A failure the site cannot follow,** as it reads no booking, is logged and
   mailed each time it happens, saying what to do: a lost answer to a new booking, a hold left
   without a checkout, a confirmation not sent. A refusal the host was told of is not logged again
   on every refresh.
6. **The timer hands a session over** once it is 23.5 hours old and still not settled: the host is
   told what to check and do, and neither the timer nor the guest's return writes for it any more,
   so that nothing crosses what the host does by hand, such as a payment recorded twice or a refund
   confirmed.
7. **What was told is kept in memory.** A restart tells a failure that still stands once more. A
   mail that cannot be sent is logged and not tried again.
8. **Every alert has its row** in the table of `docs/deploying-a-site.md`, "Alerts to the host",
   changed with it in the same pull request.

## Options

<!-- prettier-ignore -->
| Option | For | Against | Result |
|---|---|---|---|
| E-mail over SMTP | Reaches the host where they already work; says what happened and what to do. | A dependency and a credential on the server; finding the booking takes the log. | Chosen. |
| A status address the uptime check watches | No new secret or service: the check is already there. | Says only that something is wrong; someone must then read the log for the booking. An event, such as a confirmation not sent, has no state to answer for. | Rejected. |
| A webhook to a push service | One URL, no dependency. | A second place the host must watch, and the URL is a secret too. | Rejected. |
| A flag on the booking in Beds24, mailed by an auto action | The host's own templates and mailbox. | Untried, and it cannot report a token that no longer renews, since the site then cannot write to Beds24. | Rejected. |

## What this rests on

- **Verified by the unit tests:** each alert begins, stands, changes and ends as decided, driven by
  the simulator where it has the failure, no mail names a booking while its log line does, and the
  sender follows the login. Mail goes to a spy on `nodemailer`'s `sendMail`.
- **Verified on the built server** (2026-12-03): with the simulator and `SMTP_URL` on a closed port,
  the demo's closed property makes one try at the first page, logged as not sent, and none at the
  next page.
- **Verified with `nodemailer`:** a percent-encoded login in `SMTP_URL` is decoded, such as
  `alerts%40example.com` to `alerts@example.com`.
- **Tried with a real mail provider** (2026-12-04): a mailbox's SMTP login sent an alert that
  arrived. The guide's going-live steps close booking first, which sends the first mail: that is the
  check that it arrives.

## Consequences

- **The mail provider sees no personal data:** a booking's ID could be traced to its guest, so only
  the server's log holds it, and a privacy policy names the log, not the provider. The log stays on
  the machine: a failed deployment's report gives the command that reads it. Whoever settles a
  booking by hand reads the log, or asks someone who can, to find it.
- **The sender's domain needs the provider's DNS records** where they are not set already.
- **The log is quieter:** a standing failure is logged when it begins, changes and ends, not on
  every refresh, run or page. An optional question left out and a room's guest limits ignored are
  still logged on every refresh, as they change nothing for a guest.
- **A session the timer cannot reach in its last half hour is not handed over,** as when the server
  or Stripe is down throughout it after a day of failed tries. Accepted as a risk: where Beds24
  refused the payment the host had its alert already, and a later return of the guest's writes
  nothing and shows the payment as arriving.
- **The host's notice of a new booking stays a Beds24 setting,** so that it covers every channel; it
  should fire on the paid booking, not on the hold the site makes before payment.
