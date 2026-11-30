import type { Booked } from './app/booked';
import { listingOf, recordPayment, sendConfirmation } from './beds24/client';
import site from './content/generated/site';
import { loadTexts } from './content/generated/texts';
import type { Language } from './content/schema';
import { inventory, languages } from './inventory';
import { holdOf, majorUnits, markSession, readSession } from './stripe';

const failed = (error: unknown, then: string) =>
  console.error(`${(error as Error).message}: ${then}`);
// The returns being answered, by session: a second tab waits for the first, so that both read the
// session after the first has marked it. One process serves the site.
const running = new Map<string, Promise<Booked | 'unknown'>>();

// The return from Stripe Checkout (ADR 18, decision 4). A session paid for a hold the server made
// is recorded the first time it is asked for: the payment and `confirmed` in Beds24, then the
// session's mark, then Beds24's confirmation e-mail. A marked session is not recorded again, and
// a failed mark sends no e-mail. Nothing of the guest's is read, nor the session's ID logged.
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
  const { booking, arrival, adults, children } = hold;
  const amount = majorUnits(session.amount_total, session.currency);
  const booked: Booked = {
    booking,
    slug: apartment.slug,
    arrival,
    adults,
    children,
    amount,
    currency: session.currency.toUpperCase(),
    recorded: true,
    // Without the room's facts the page shows the stay all the same.
    listing: await inventory()
      .then(({ rooms }) => listingOf(rooms, hold.roomId, languages))
      .catch(() => null),
  };
  if (session.metadata['recorded']) return booked;

  const texts = await loadTexts[language.code]();
  try {
    await recordPayment(
      booking,
      { description: texts.book.lines.payment, amount },
      session.payment_intent ?? '',
    );
  } catch (error) {
    failed(error, `booking ${booking} is paid; a reload of its confirmation tries again`);
    return { ...booked, recorded: false };
  }
  try {
    await markSession(id, 'recorded', booking);
  } catch (error) {
    failed(error, `booking ${booking} is confirmed: send its confirmation from Beds24`);
    return booked;
  }
  await sendConfirmation(booking).catch((error: unknown) =>
    failed(error, `booking ${booking} is confirmed: send its confirmation from Beds24`),
  );
  return booked;
}
