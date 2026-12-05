---
path: privacy
description:
  Which data this website and your booking use, who receives them and what rights you have.
---

# Privacy

> :info: Firn & Farn is made up: this website is a demo, and the company is an example. What this
> page says about your visit and your browser is true of this website, though. Its booking is
> simulated, as “When you book” explains.

## Who is responsible

Firn & Farn Appartements GmbH, Musterweg 0, 5753 Saalbach, Austria,
[demo@vikkoch.com](mailto:demo@vikkoch.com). We have no data protection officer; please write to us
directly.

## In short

- No tracking, no analytics, no advertising.
- Fonts, the map and pictures come from our own server, not from third parties.
- Our server keeps no access log.
- Bookings go to our booking system, Beds24, and payments to Stripe; our server keeps neither. On
  this demo both are simulated.
- You enter your card details on Stripe's payment page only; they never reach our server.

## When you visit the website

With every request your browser sends its IP address and technical details such as its language. Our
server needs them to deliver the page and keeps no access log. To limit how often bookings can be
started, and the return from payment, it keeps the IP address and the times of these requests in
memory for an hour, and then forgets them. It records only error messages, for example when Beds24
does not answer, and when such an error is resolved. One about a booking may name its number,
apartment and dates, and the number and amount of its payment at Stripe, never your name or contact
details; newer messages replace them. The legal basis is our legitimate interest in running the
website securely and reliably (Art. 6(1)(f) GDPR).

The server is rented from a hosting provider, which acts for us as a processor.

## What stays in your browser

The website keeps what it needs to show itself as you asked for it in your browser, so it does not
ask for consent (§ 165(3) of the Austrian Telecommunications Act 2021):

| Name      | Kind            | What it holds                                                                                               | How long                                                    |
| --------- | --------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| “season”  | Local storage   | The season shown and the day it was stored                                                                  | Used for 30 days, then replaced or deleted on a later visit |
| “view”    | Cookie          | That you chose the calendar in the booking panel                                                            | 30 days at most                                             |
| “booking” | Session storage | Your answers in the booking form, and a random token with which our server frees a week you did not pay for | Until the booking is paid or you close the tab              |

## When you book

On this demo the free weeks and prices come from a simulator, which also stands in for Beds24 and
Stripe. What you enter in the booking form passes through our server to the simulator. It keeps the
stay, the number of guests and the children's ages in its memory until it restarts, never your name
or contact details. Its payment page takes no card, and nothing is paid. A website with Beds24 and
Stripe works like this:

The free weeks and prices come from Beds24, our booking system. When you book a week, you enter your
details in our booking form: at least first name, surname and email, and whatever else the form asks
or you choose to give. Our server passes them to Beds24, which keeps the booking for us. It passes
the amount, your email address and the booking's number, stay, number of guests and children's ages
to Stripe, our payment provider, and takes you to Stripe's payment page. You enter your card details
there: Stripe secures them to the card industry's security standard (PCI DSS), and they never reach
our server. Our server neither stores nor logs your details.

The legal basis is the rental contract you make with us (Art. 6(1)(b) GDPR). We keep bookings for
seven years, as tax law requires (§ 132 of the Federal Fiscal Code).

After you have paid, Stripe sends you back to our confirmation page. Its address carries the number
Stripe gave the payment, with which our server asks Stripe whether it is paid, and the arrival day;
it carries no name or contact details. Beds24 then sends you the booking confirmation by email.

## Who receives data

| Recipient                            | What for                           | Role                |
| ------------------------------------ | ---------------------------------- | ------------------- |
| Hosting provider                     | Running the server                 | Processor           |
| Beds24                               | Booking system                     | Processor           |
| Stripe                               | Paying for your booking            | Separate controller |
| Municipality of Saalbach-Hinterglemm | Guest registration and tourist tax | Legal obligation    |

If you write to us or call us, we use your details only to answer you.

## Your rights

You have the right to

1. access the data we hold about you,
2. have wrong data corrected,
3. have data erased, unless a law obliges us to keep it,
4. restrict its processing,
5. data portability, and
6. object to processing based on legitimate interest.

To use them, write to [demo@vikkoch.com](mailto:demo@vikkoch.com). You can also complain to the
Austrian Data Protection Authority, Barichgasse 40–42, 1030 Vienna,
[dsb.gv.at](https://www.dsb.gv.at).
