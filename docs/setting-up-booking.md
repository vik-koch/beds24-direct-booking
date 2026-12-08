# Setting up Beds24 and Stripe for booking

A deployment books through its own Beds24 account and takes the payment on its own Stripe account
([ADR 18](adr/0018-booking-through-the-api-and-stripe-checkout.md)). This guide goes from a new
account at each to a test booking on the site. The machine and the repository come first, as
[deploying a site](deploying-a-site.md) describes them; this guide fills in their `BEDS24_*` and
`STRIPE_KEY` secrets.

Each step says what it rests on. **Tried** means the maintainer did it on the business's accounts
during the spikes of November 2026 or the test round of 1 to 3 December 2026, recorded in
[the Beds24 findings](beds24-findings.md). **Documented** means it is taken from Beds24's wiki or
Stripe's documentation, read on 2026-12-01, and not yet done by us. Control-panel menus move: where
a path below no longer matches, the setting's name still does.

## Beds24

On a trial account, Beds24's own booking page answered "An error has occured" to a booking and
created none (tried); whether the API books on a trial account is not checked. The account the
booking step was tried on had a plan that books.

1. **The properties and their rooms.** Each apartment is one room type with one unit, in a property
   of its own or beside others; the site does not support several units of one type. Its facts,
   texts and prices are what the site shows, as the list below says. The room's ID goes into the
   apartment's file in the content (`roomId`).
2. **The languages.** Every language the site has is switched on in Beds24 (documented: Settings,
   Booking Engine, Internationalization), and each room's and property's texts are written in it.
   The site matches them by the language's first part: `de-AT` reads Beds24's `de`.
3. **Weeks and prices.** Minimum stay 7 on every date, and the override "No check in or out" on
   every day but the arrival weekday (tried). Each night of a week to be sold needs a daily price
   (Price 1) and the room free: a week shows on the site only when both its ends allow arrival and
   departure and its seven nights are free and priced. The arrival weekday may differ from one
   period to the next, such as Saturdays in winter and Sundays in summer. The minimum and maximum
   stay, the room's (Properties, Rooms, Rules) and its rate's, must allow seven nights: the control
   panel keeps no daily maximum below the room's minimum (tried). A period opened otherwise, for
   shorter stays with arrival on more days or with a stay limit that rules out a week, offers no
   weeks on the site, though Beds24's own booking page would take its stays; the host gets an alert
   naming its arrival days (tried). For the test booking below, price and open a week in a season
   the site shows, or one for each of its checks. Beds24 checks the chosen week again when it is
   booked.
4. **The booking rules** (Booking Engine, Property Booking Page, Booking Rules). The booking type
   "confirmed with deposit collection 1", with deposit 1 at 100 % and no fixed amount, deposit 2 at
   nothing, and the near-term and exceptional types off, past, the same or "Blackout period" (tried;
   [ADR 19](adr/0019-the-booking-form-asks-what-beds24-asks.md), decision 6). Otherwise the site
   closes the property's booking and logs why. A blackout closes weeks, not the booking: Near Term
   Bookings as a blackout for some days in advance closes the weeks arriving within them, and
   Exceptional Period Bookings as a blackout closes every week with a night between its first and
   last night, as Beds24's booking page does (tried). The payment gateways Beds24 offers stay as
   they are: the site does not use them.
5. **The booking questions** (optional). Which guest fields the form asks, which must be answered,
   their order, and up to ten questions of the host's own, each with its text in every language of
   the site and a choice's options in brackets: `Arriving by [Car][Train]` (tried; ADR 19). A
   question the site cannot ask is logged when the server loads the property: an optional one is
   left out, a compulsory one closes the property's booking. First name, surname and e-mail are
   always asked and must be answered, as Stripe and the confirmation need them. Where Beds24 makes
   one optional, it keeps its place and is required; where Beds24 leaves one out, it comes first, in
   that order.
6. **The tourist tax** (optional). One upsell item of type "obligatory" or "obligatory tax", per
   adult, per night or once per stay (tried); where a property has several, the first counts. The
   site takes its amount and basis only, adds it to the price and books it as a line of its own. Its
   name on the site, on Stripe's page and in the confirmation is the content's (`book.tax` and
   `book.lines.tax`), not the item's name in Beds24.
7. **The token.** Under Settings, Marketplace, API (documented), generate an invite code:
   - **Scopes:** `read:inventory` and `read:properties` for the listings; `write:bookings`,
     `write:bookings-personal` and `write:bookings-financial` for booking (tried: these five run the
     whole booking step). Scopes cannot be changed later (documented): a code with the wrong ones is
     replaced by a new one.
   - **IP whitelisting:** the machine's public address, IPv6 too if it uses one (tried: the code was
     refused from another address). The token can change any booking by its number, so it must not
     work from anywhere else.
   - **Exchange the code on the machine, at once,** as it expires after 24 hours (documented).
     Beds24 shows only the code, never the refresh token:
     `curl -H "code: <invite code>" https://api.beds24.com/v2/authentication/setup` answers a
     `refreshToken` (tried). It goes into the secret `BEDS24_REFRESH_TOKEN`. A refresh token lives
     while it is used within 30 days (documented), so a site stopped for longer needs a new code.
     Whitelist no other address, not even for the exchange.
8. **Beds24's own booking page goes to the site,** so that its form never takes a booking past the
   site's rules (ADR 18, decision 9). Settings, Booking Engine, Property Booking Page, Behaviour:
   "Booking Redirect" set to "Immediately" and "Booking Redirect Url" to the apartment's page, with
   Beds24's language in place of the prefix, such as
   `https://example.com/[GUESTLANGUAGE]/apartments/<slug>` (tried). Beds24 offers only the languages
   switched on for the property, which are the site's, and the site sends a language's prefix with
   another language's path on to its own page. Check it afterwards by opening the property's booking
   page link from the control panel, also with `&lang=` and the second language added. The account's
   multiple-property booking page redirects too, once a visitor checks availability (tried).
9. **The guest's confirmation.** The site has Beds24 send its confirmation e-mail once the payment
   is recorded, in the booking's language (tried). It is set up under Settings, Guest Management,
   Confirmation Messages (documented): a first part per language, and parts Beds24 appends after it.
   - **The first part takes full HTML** (tried). [`booking-email.html`](booking-email.html) is a
     template in the demo's colours, whose header follows the stay's season; its comment says which
     colours to replace. Write one copy per language of the site.
   - **Switch off every part Beds24 appends** (tried): they list Beds24's own details in plain text,
     such as the room's internal name and an empty "Rate:".
   - **Use only what an API booking fills in:** the template's variables were tried; dates are
     written in the booking's language. The apartment's name is Beds24's, not the site's:
     `[ROOMNAME]` prints the room's Display Name and `[PROPERTYNAME]` the property's name, so take
     the one that names it as the site does, and check it in the preview. Leave out a field the form
     does not ask (see the booking questions above), a cancellation link if guests should not cancel
     on their own, and any text about paying by Beds24's gateway, since the guest has paid on the
     site already.
   - **`[PRICE]` needs the currency symbol** under the property's Price and Currency settings: it
     prints "Currency Symbol to Show after Price" as written, so ` €` with its leading space gives
     `2,253.60 €` (tried). The number is written in the booking's language.
   - **No auto action for the same mail:** an auto action sends too, so one left on doubles the
     guest's mail (tried).
   - **Preview it** with the Confirmation Messages simulator (documented: it takes a booking number)
     on the test booking below.
10. **Sending from the deployment's domain.** Without this, Beds24 sends from its own server and a
    confirmation at the demo's domain landed in spam (tried). Under Settings, Account, Outgoing
    Email (documented), choose the own address and the mail provider that sends it, by SMTP or
    Mailgun. Then, at the domain's DNS:
    - **SPF:** Beds24 names `v=spf1 include:mail.beds24.com ~all` for mail its server sends; with
      SMTP or Mailgun, the provider's own `include` is the one that counts. A domain has one SPF
      record, so the includes go into the same one.
    - **DKIM and DMARC:** Beds24's wiki says nothing of them. With SMTP or Mailgun the provider
      signs and names its DKIM record. A DMARC record, the TXT value `v=DMARC1; p=none` at
      `_dmarc.<domain>`, is needed: without it Outlook put the confirmation in spam (tried).
    - **Check it** with the page's "Send Test Email" and with the test booking's confirmation: it
      must arrive in the inbox, and its headers must show `dmarc=pass` for the deployment's From
      domain (tried). SPF and DKIM can pass for the provider's own domain while DMARC fails.
11. **A cot for a baby** (optional). A booking with a baby has the info item `BABIES`, with the
    number of babies; one without has none (tried). The item is there from the hold on, before the
    guest pays, so an auto action (Settings, Guest Management, Auto Actions) that e-mails the
    cleaners needs two conditions: status confirmed and info code `BABIES` (documented, not tried).
    Its e-mail can name the number as `[BOOKINGINFOCODETEXT:BABIES]`, as the guest's confirmation
    does (tried).

12. **The booking webhook** (optional, ADR 25). Without it a booking made elsewhere shows on the
    site within 5 minutes. With it, a booking made in the control panel or on Beds24's booking page
    shows on the next page view after Beds24's call, which came within seconds (tried). On each
    property, under Properties, Access, Booking Webhook (seen): Webhook Version "1", which sends
    only the booking's ID and status in the address (`?bookid=<id>&status=new` or `modify`), URL
    `https://<domain>/beds24/booking`, and Custom Header `X-Webhook-Secret: <secret>`, the secret
    `BEDS24_WEBHOOK_SECRET` holds ([deploying a site](deploying-a-site.md)). Beds24 calls it for a
    booking made or cancelled by hand or on its booking page (tried), not for a change made through
    the API. Version 1 does not repeat a call that failed; the site renews every 5 minutes anyway
    (tried).

## Stripe

1. **The account,** for the business that lets the apartments. Its public business name, support
   contact and the address of the rental terms are set under Settings, Public business information;
   the icon, logo and accent colour Checkout shows under Settings, Branding (documented).
2. **The statement descriptor** (Settings, Business details: 5 to 22 Latin characters) is what the
   guest's card statement shows; a line in the terms or the FAQ saying what it is helps against
   disputes ([Stripe's review](stripe-review.md)).
3. **The restricted key.** Under Developers, API keys, "Create restricted key": a name, and
   "Checkout Sessions" set to "Write", every other resource left at "None" (documented; such a key
   creates, reads and lists sessions and is refused for customers, charges and the balance, tried).
   It goes into the secret `STRIPE_KEY`. Copy it at once: a live key cannot be shown again
   (documented). Test mode and live mode have their own keys, `rk_test_…` and `rk_live_…`.
4. **Payment methods.** The site asks Stripe for cards only, whatever the account has switched on
   (tried: without it, the test account offered Klarna, Bancontact and EPS too). Apple Pay comes
   with cards (tried: offered in Safari on an iPhone, and a test-mode payment with it recorded in
   Beds24); Google Pay was not offered on the one Android device tried.
5. **The API version** is the site's: it names the version it was tried on in every call, so the
   account's default does not matter (tried on 2026-12-01: Stripe's current version refuses the
   site's sessions).
6. **No webhook.** The site settles a payment whose guest never returned by listing recent sessions
   every five minutes (ADR 18, decision 5); the account needs no endpoint and no signing secret.

## A test booking

With the test key in `STRIPE_KEY`, the token in `BEDS24_REFRESH_TOKEN` and `SIM_IMAGE` unset, deploy
the site with `SITE_PASSWORD` set ([deploying a site](deploying-a-site.md)). It stays set while the
test key is in and booking is open: anyone else reaching the site could book real weeks in Beds24
with a test card. Each paid check takes its week: cancel the booking in Beds24 and wait until the
week shows free on the site again before the next check, unless it has a week of its own. Then, on
the site:

1. **Book a week** that is free, with a child if the room asks for children, and answer the form.
2. **Pay** with Stripe's test card `4242 4242 4242 4242`, any future date and any CVC. A second
   booking with `4000 0000 0000 3220` goes through 3-D Secure (documented).
3. **The site** shows the confirmation with the booking's number.
4. **Beds24** has the booking `confirmed`, the price, an invoice line per charge in the guest's
   language, the payment as a line of its own, the children's ages as the info item `CHILDREN` (and
   `BABIES` with a baby) and Stripe's payment as `STRIPE_PAYMENT`. The week is taken on the site
   after its next refresh.
5. **Stripe** has the session paid, in the dashboard's test mode.
6. **The guest's confirmation** arrives in the inbox, in the language booked in, as step 9 of Beds24
   set it up.
7. **A cancelled payment:** start a booking, and leave Stripe's page by its back link. The site
   shows the form again, and Beds24 has that booking cancelled (tried).
8. **A guest who does not come back:** close the tab on Stripe's page, once without paying and once
   right after paying. About 45 minutes after the booking started, the site cancels the unpaid one
   and frees its week, and records the paid one and has Beds24 send its confirmation (tried). The
   timer runs only in the built server, not in the development server.
9. **Clean up:** cancel the test bookings in Beds24. A test payment needs no refund.

## Going live

1. **Close booking,** while the test key is still in place: set the properties' booking type in
   Beds24 to anything but "confirmed with deposit collection 1". The site then closes their booking,
   their apartments say they cannot be booked online instead of a button, and the server logs it
   once at its next refresh (ADR 19, decision 6). With alerts set up, the host gets a mail for each
   property ([deploying a site](deploying-a-site.md#alerts-to-the-host)).
2. **Open the site** once the server's log, or a mail, names every property's booking as closed; an
   apartment with a week on offer also says on its page that it cannot be booked online. Then unset
   `SITE_PASSWORD` and deploy. Stripe's review needs the site without a password, with its terms,
   privacy page and contact ([Stripe's review](stripe-review.md)).
3. **Apply** for live payments in Stripe, and wait for the approval.
4. **Open booking:** create the restricted key again in live mode, with the same permission, put it
   into `STRIPE_KEY` and deploy, then set the booking type back as in step 4 of Beds24. Booking
   opens at the server's next refresh of the listings.

Never test with a real card in live mode: Stripe's terms forbid it (documented). The first real
guest's payment shows the live path.

## Running it

- **Leave a `new` booking alone.** The site holds a week as a `new` booking while its guest pays,
  and cancels it by itself about 45 minutes later if the guest does not pay. Cancelled or deleted in
  Beds24 meanwhile, it does not stop the payment: a cancelled one is confirmed again when the guest
  pays, and for a deleted one the guest pays for no booking and the server tells the host that
  Beds24 does not record the payment (Beds24's refusal tried). Then refund the guest. The site
  cannot tell a deleted booking from Beds24 being unreachable, as its token reads no booking.
- **A connected Booking.com listing** gets the week closed while the site's guest pays, a few
  minutes after the hold, and open again when it is cancelled (tried); the weekly rule reaches it as
  days closed to arrival and departure ([findings](beds24-findings.md#bookable-weeks)). Other
  channels are not tried.
- **Block weeks and add bookings around a payment with care:** Beds24's control panel lets the host
  overlap a `new` booking, and the guest's payment then confirms it beside the other (tried).
- **Refunds are made by hand** (ADR 18): first in Stripe's dashboard, under Payments, the payment,
  Refund, in full or in part; the guest's bank shows it within 5 to 10 business days, and Stripe
  keeps its fee. Then cancel the booking in Beds24, or record the refund there (documented, not
  tried).
- **Stripe's own receipt** goes to the guest's e-mail beside Beds24's confirmation when the
  account's Customer emails settings send one for successful payments; in test mode it is not sent
  (documented, not tried). Whether to send both is the host's choice.

## What the site reads, requires and ignores

Every Beds24 setting the site depends on, so that Beds24 and the site can be kept in step.
**Required:** the site does not book, or shows no price, without it. **Followed:** the site does
what the setting says, and works without it. **Ignored:** the site does not read it, whatever it
says. The findings say how each behaves on the wire.

<!-- prettier-ignore -->
| Setting in Beds24 | The site | How it behaves |
|---|---|---|
| One unit per room type | Required. Several units of one type are not supported | [Listing data](beds24-findings.md#listing-data) |
| The booking type "confirmed with deposit collection 1", deposit 1 at 100 %, deposit 2 at nothing, near-term and exceptional types off, past, the same or a blackout | Required. Otherwise the property's booking is closed and the reason logged | [Booking questions](beds24-findings.md#booking-questions) |
| A near-term or exceptional type "Blackout period" | Followed: the weeks it touches are not offered, the property's other weeks are | [Bookable weeks](beds24-findings.md#bookable-weeks) |
| The token's five scopes and the IP whitelist | Required. Without a scope a call answers 401 | [Access and limits](beds24-findings.md#access-and-limits) |
| Daily prices, availability and the override that opens the arrival day | Required. A week is bookable when both its ends allow arrival and departure and its seven nights are free and priced. The calendar's override "Blackout" makes its day taken | [Bookable weeks](beds24-findings.md#bookable-weeks) |
| One rate, priced per room: Price 1, "price for" the maximum capacity, no extra person or child charge | Required. The site shows the sum of Price 1 times the booking page multiplier and charges what `offers` answers; a rate priced per guest, or a second rate, could change the quoted price (not checked) | [Prices](beds24-findings.md#prices) |
| The room's cleaning fee, security deposit, tax per person and tax percentage at 0 | Required. Cleaning belongs in the daily price; whether `offers` adds these fields is not checked | [Prices](beds24-findings.md#prices) |
| Minimum and maximum stay, the day's and the rate's, allowing seven nights | Required. A week whose arrival day's limits rule it out, or with an arrival day inside it, is not offered, and the host is alerted | [Bookable weeks](beds24-findings.md#bookable-weeks) |
| The booking page multiplier, written `*0.9`, or empty | Required in this form. Written otherwise, the property shows no price and the reason is logged | [Prices](beds24-findings.md#prices) |
| The site's languages switched on, with texts in each | Required for the texts. A text missing in a language shows nothing there | [Listing data](beds24-findings.md#listing-data) |
| The lead time (a price rule's minimum days until check-in) | Followed. The smallest among a room's rules that allow a week counts | [Bookable weeks](beds24-findings.md#bookable-weeks) |
| The rate's restriction strategy, Block Dates after Check-out, the same-day booking cut-off | Ignored. The site reads the arrival day's stay limits; how "Stay Through" applies them to later nights is not checked. The site does not apply the cut-off: with a lead time of at least one day it cannot matter, with none a week arriving today is offered whatever the cut-off | [Not verified](beds24-findings.md#not-verified) |
| Guest cancellation (Booking Rules, Allow Guest Cancellation) at "never" | Required. A guest who cancelled through Beds24 would get no refund from Stripe; a guest cancels by writing to the host, who refunds, as the demo's terms say | [Booking questions](beds24-findings.md#booking-questions) |
| Deposit non-payment ("cancel") | Ignored by the site. It sets the first status of a booking made on Beds24's own booking page, until its payment (Beds24's help text); a booking made through the API takes the status the site sends | [Booking questions](beds24-findings.md#booking-questions) |
| Auto actions | Followed by Beds24: they fire for bookings made through the API too, so none may ask the guest to pay or repeat the confirmation | [Guests](beds24-findings.md#guests) |
| Vouchers, discounts, and upsell items that are not obligatory per adult | Ignored: the site offers none. An obligatory item per adult, per night or once, is charged as the tourist tax whatever its name, and only the first: a fee per adult goes into the daily price, and a property without tourist tax has no such item | [Prices](beds24-findings.md#prices) |
| The guests: `maxPeople`, and `maxAdult` and `maxChildren` | Followed by the total. A room limiting adults or children apart from its total is logged and taken by its total | [Guests](beds24-findings.md#guests) |
| The booking questions: the 16 guest fields and the 10 questions of the host's own | Followed: shown, required and ordered as Beds24 sets them, except first name, surname and e-mail, which are always required. One the site cannot ask is left out if optional and closes the booking if compulsory | [Booking questions](beds24-findings.md#booking-questions) |
| The tourist tax: an obligatory upsell item per adult, per night or once | Followed: the first such item, its amount and basis. Its name and a tax per room are ignored | [Prices](beds24-findings.md#prices), [Guests](beds24-findings.md#guests) |
| One currency for every property | Required. Every price on the site shows in the first listed room's currency, while Stripe charges the booked room's | [Prices](beds24-findings.md#prices) |
| Address, city, check-in and check-out times, registration number, size, feature codes | Followed, on the apartment's page | [Listing data](beds24-findings.md#listing-data) |
| Room headline, Booking Engine Room Description 1, house rules | Followed, on the apartment's page; the description's HTML passes a sanitiser | [Listing data](beds24-findings.md#listing-data) |
| The guest confirmation, Outgoing Email | Followed: Beds24 sends it when the site asks | [Booking through the API](beds24-findings.md#booking-through-the-api) |
| Booking Redirect | Followed by Beds24's page, not read by the site | [The booking page](beds24-findings.md#the-booking-page) |
| Beds24's payment gateways, and what happens to an unpaid deposit | Ignored. The guest pays on the site's Stripe Checkout | [Paying through Stripe Checkout](beds24-findings.md#paying-through-stripe-checkout) |
| Booking Return URL and Booking Failed URL | Ignored. Only Beds24's own booking page uses them | [The booking page](beds24-findings.md#the-booking-page) |
| The booking page's design, custom CSS and guest verification | Ignored | [The booking page](beds24-findings.md#the-booking-page) |
| Other upsell items, the cleaning fee, a room's tax per person or percentage | Ignored. Cleaning belongs in the daily price | [Prices](beds24-findings.md#prices) |
| Property descriptions, location, directions, general and cancellation policy | Ignored. The site's own pages and terms say these | [Listing data](beds24-findings.md#listing-data) |
| Pictures | Ignored: not in the API. The content lists them | [Listing data](beds24-findings.md#listing-data) |
| The property's webhook URL | Ignored | [The calls](beds24-findings.md#the-calls) |

What a deployment sets in its own content instead ([content](content.md)):

- **`site.json`:** the languages, the apartments in their order, the babies' age and number, and the
  contact.
- **An apartment's file:** its Beds24 room ID, its name and its pictures.
- **The texts files:** the labels of the guest fields (`book.fields`), the invoice lines that
  Beds24's confirmation and Stripe's page show as they are (`book.lines`), and the line linking the
  rental terms (`book.terms`).
- **The pages:** the rental terms and the privacy page, which say how booking and paying work.
