# ADR 25: Beds24's booking webhook renews the cache, and a timer bounds its age

Status: accepted, 2026-12-08. Group: stack. Extends ADR 6's decision 6.

## Context

ADR 6's cache serves an answer as fresh for 2 minutes. After that it serves the old answer while a
refresh runs behind the page, for up to 24 hours, the window meant for outages. How old the weeks
are therefore depends on traffic: the first visitor of a quiet site can see an answer hours old.
Only the site's own holds renew the cache. A booking from a channel, or a hold through another site
on the same account, waits for the next refresh. On a live deployment, a week held elsewhere still
showed as free for 3 to 5 minutes.

No week can be booked twice: the booking step asks `offers` and books with `checkAvailability`. But
the guest chooses a week that looks free and only learns at the booking step that it is taken.

## Decision

1. **Beds24's booking webhook calls `/beds24/booking`,** which renews the cache and answers 204
   without waiting for Beds24. Page views wait for that renewal, as after the site's own holds, and
   are served the last answer if it fails. It is set on each property (Properties, Access, Booking
   Webhook) in version 1, a `GET` that names only the booking's ID and status. Version 2, a `POST`
   with the booking in its body, is taken too and its body never read. Version 2 retries a failed
   call, but even "no personal data" carries the guest's country, comments, notes and the payment's
   ID, and its retry, about 3 minutes later, comes little before the timer's refresh.
2. **The webhook carries a secret in the header `X-Webhook-Secret`,** which Beds24's Custom Header
   field sends and `BEDS24_WEBHOOK_SECRET` holds. A call without it answers 401. Without the setting
   the route does not exist. It comes before the site's password, as Beds24 sends only its own
   header.
3. **The server refreshes the cache every 5 minutes** whatever the traffic, a fixed interval rather
   than a setting, and pages are served the last answer meanwhile. It covers a lost delivery and
   what the webhook does not report, such as a week the host closed. A refresh costs about 3 of the
   100 credits Beds24 allows per 5 minutes.

## Options

<!-- prettier-ignore -->
| Option | For | Against | Result |
|---|---|---|---|
| A shorter fresh window, such as 1 minute | No route, no setting at Beds24. | Still traffic-bound: a quiet site serves an old answer to its first visitor. Five times the credits at most. | Rejected. |
| An answer older than about 5 minutes makes the page wait for Beds24 | Bounds the age without a timer and costs nothing while nobody visits. | That visitor waits for Beds24; a booking still shows only minutes later. | Rejected for the timer, which makes nobody wait. |
| The booking webhook alone | Seconds instead of minutes. | Version 1 does not retry a failed call, Beds24 calls it for no change made through the API, and a week closed by hand is no booking. | Taken with the timer. |
| Version 2 of the webhook | Retries a failed call. | Sends the booking with the guest's country, comments, notes and the payment's ID, though the site reads none of it; its retry came about 3 minutes later, little before the timer's. | Accepted by the route, not set up. |
| Beds24's inventory webhook beside the booking webhook | Would report closed weeks and prices too. | A second setting for changes the host makes and can wait 5 minutes for. | Rejected. |

## What this rests on

- **Seen in Beds24's control panel** (2026-12-08): the webhook is a property setting with a version
  ("1", "2 - no personal data", "2 - with personal data"), a URL and a Custom Header field whose
  lines are sent as `header-name: header-value`.
- **Verified by the e2e suite against the simulator,** which calls a configured webhook after each
  booking it makes or changes: a week booked outside the site shows as booked, and free again once
  cancelled, within seconds; a call without the secret answers 401.
- **Seen on the wire** (2026-12-08, `docs/beds24-findings.md`): both versions send the custom
  header; version 1 a `GET` for a booking made and cancelled in the control panel, version 2 a
  `POST` with the booking for a cancellation. Bookings on Beds24's booking page call it too. Changes
  made through the API call it in neither version, so the site's own renewal after its holds stays,
  and holds through another site on the same account wait for the timer.
- **A failed call** (seen, answered with 500): version 1 does not repeat it, version 2 did once,
  about 3 minutes later. Later changes are sent either way. The timer is what catches up after a
  deploy or an outage.
- **Not checked yet:** a channel booking.

## Consequences

- **A booking Beds24 reports shows on the next page view after its call,** which came within
  seconds: one made in the control panel or on Beds24's booking page. Holds through another site on
  the same account, and anything else, show within 5 minutes; channel bookings are not checked yet.
  Later while Beds24 cannot be reached.
- **A deployment that wants the webhook sets the secret** and the webhook on each property. Without
  them it has the timer alone.
- **A delivery costs a refresh, and pages wait for it.** Deliveries that overlap share one, but
  about 30 within 5 minutes, each after the last refresh ended, such as a host changing that many
  bookings in the control panel, would spend Beds24's credits; pages then get the last answer and
  the booking step fails until the limit resets. A page waits for a refresh already running and the
  renewal after it, at most about 20 seconds while Beds24 hangs (each call times out after 5
  seconds, a token renewal included), where 1.0.0 served the last answer at once. Both are accepted:
  a site of a few apartments changes a few bookings a day.
- **The timer spends credits while nobody visits,** and logs one failed refresh per interval while
  Beds24 cannot be reached.
