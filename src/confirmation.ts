import { alert, alertState } from './alerts';
import type { Booked } from './app/booked';
import { listingOf, recordPayment, sendConfirmation } from './beds24/client';
import site from './content/generated/site';
import { loadTexts } from './content/generated/texts';
import type { Language } from './content/schema';
import { inventory, languages } from './inventory';
import { holdOf, majorUnits, markSession, readSession, type Session } from './stripe';

// A paid session whose payment Beds24 may not have, told the host by booking until it has: `state`
// goes on from "Booking 3 is paid in Stripe, payment pi_… of 1290 EUR, ".
export const paymentAlert = (
  session: Session,
  booking: number,
  state: string | null,
  detail?: string,
) =>
  alertState(
    `payment ${booking}`,
    state &&
      `Booking ${booking} is paid in Stripe, payment ${session.payment_intent} of ` +
        `${majorUnits(session.amount_total, session.currency)} ` +
        `${session.currency.toUpperCase()}, ${state}`,
    `Booking ${booking}'s payment ${session.payment_intent} is recorded in Beds24 now: check ` +
      'that its invoice holds it once, as a try whose answer was lost may have recorded it too',
    detail,
  );

// A session the timer has handed to the host (settle.ts): no return writes for it any more either,
// so that nothing crosses what the host does by hand.
export const handedOver = (session: Session) => session.created < Date.now() / 1000 - 23.5 * 3600;

// A mark whose answer was lost, seen saved after all: no try sends the confirmation then.
export const markSeen = (booking: number) =>
  alertState(
    `mark ${booking}`,
    null,
    `Booking ${booking}'s session in Stripe has its mark after all, so its confirmation was not ` +
      'sent: send it from Beds24',
  );

// The returns being answered, by session: a second one waits for the first, so that both read the
// session after the first has marked it. And the sessions whose payment Beds24 has but whose mark
// failed. One process serves the site, and Express's bundle and Angular's take the one state the
// first made: the timer confirms from the one, the confirmation page from the other.
interface Confirming {
  running: Map<string, Promise<Booked | 'unknown'>>;
  unmarked: Set<string>;
}
const shared = globalThis as Record<symbol, Confirming | undefined>;
const { running, unmarked }: Confirming = (shared[Symbol.for('confirming')] ??= {
  running: new Map(),
  unmarked: new Set(),
});

// The return from Stripe Checkout (ADR 18, decision 4). A session paid for a hold the server made
// is recorded the first time it is asked for: the payment and `confirmed` in Beds24, then the
// session's mark, then Beds24's confirmation e-mail. A marked session is not recorded again; a
// failed mark sends no e-mail, and the next try marks it without a second payment. Nothing of the
// guest's is read, nor the session's ID logged.
export function confirm(id: string, language: Language) {
  const answer = (running.get(id) ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => record(id, language));
  running.set(id, answer);
  void answer
    .finally(() => running.get(id) === answer && running.delete(id))
    .catch(() => undefined);
  return answer;
}

async function record(id: string, language: Language): Promise<Booked | 'unknown'> {
  const session = await readSession(id);
  const hold = session?.payment_status === 'paid' ? holdOf(session) : null;
  const apartment = site.apartments.find(({ roomId }) => roomId === hold?.roomId);
  if (!session || !hold || !apartment) return 'unknown';
  const { booking, arrival, adults, ages } = hold;
  const amount = majorUnits(session.amount_total, session.currency);
  const booked: Booked = {
    booking,
    slug: apartment.slug,
    arrival,
    adults,
    ages,
    amount,
    currency: session.currency.toUpperCase(),
    recorded: true,
    // Without the room's facts the page shows the stay all the same.
    listing: await inventory()
      .then(({ rooms }) => listingOf(rooms, hold.roomId, languages))
      .catch(() => null),
  };
  if (session.metadata['recorded']) {
    markSeen(booking);
    return booked;
  }
  if (handedOver(session)) return { ...booked, recorded: false };

  const texts = await loadTexts[language.code]();
  if (!unmarked.has(id)) {
    try {
      await recordPayment(
        booking,
        { description: texts.book.lines.payment, amount },
        session.payment_intent ?? '',
      );
    } catch (error) {
      paymentAlert(
        session,
        booking,
        'but the payment is not recorded in Beds24: Beds24 may be unreachable or refuse it, as ' +
          'for a booking deleted meanwhile; the timer tries again every five minutes for a day',
        (error as Error).message,
      );
      return { ...booked, recorded: false };
    }
    paymentAlert(session, booking, null);
    unmarked.add(id);
  }
  const mark = `mark ${booking}`;
  const marked = `Booking ${booking}'s session in Stripe is marked as recorded now`;
  try {
    await markSession(id, 'recorded', booking);
  } catch (error) {
    // Stripe may have saved a mark whose answer was lost: no later try sends a marked one's e-mail.
    const read = await readSession(id).catch(() => null);
    if (!read?.metadata['recorded']) {
      const confirmed =
        `Booking ${booking} is confirmed in Beds24, ` + 'but its session in Stripe is not marked';
      alertState(
        mark,
        read
          ? `${confirmed}: the timer marks it and has Beds24 send its confirmation`
          : `${confirmed}, or its mark was lost: if the session has the metadata \`recorded\`, ` +
              'send its confirmation from Beds24; if not, the timer marks it and sends it',
        marked,
        (error as Error).message,
      );
      return booked;
    }
  }
  alertState(mark, null, marked);
  unmarked.delete(id);
  await sendConfirmation(booking).catch((error: unknown) =>
    alert(
      `${(error as Error).message}: booking ${booking} is confirmed: ` +
        'send its confirmation from Beds24',
    ),
  );
  return booked;
}
