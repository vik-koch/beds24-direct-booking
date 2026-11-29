import type { Booked } from './app/booked';
import { listingOf, recordPayment, sendConfirmation } from './beds24/client';
import site from './content/generated/site';
import { loadTexts } from './content/generated/texts';
import type { Language } from './content/schema';
import { inventory, languages } from './inventory';
import { holdOf, majorUnits, markSession, readSession } from './stripe';

const failed = (error: unknown, then: string) =>
  console.error(`${(error as Error).message}: ${then}`);

// The return from Stripe Checkout (ADR 18, decision 4). A session paid for a hold the server made
// is recorded the first time it is asked for: the payment and `confirmed` in Beds24, then the
// session's mark, then Beds24's confirmation e-mail. A marked session is not recorded again, and
// a failed mark sends no e-mail. Nothing of the guest's is read or logged.
export async function confirm(id: string, language: Language): Promise<Booked | 'unknown'> {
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
    listing: await inventory().then(
      ({ rooms }) => listingOf(rooms, hold.roomId, languages),
      () => null,
    ),
  };
  if (session.metadata['recorded']) return booked;

  const texts = await loadTexts[language.code]();
  try {
    await recordPayment(
      booking,
      { description: texts.book.lines.payment, amount },
      session.payment_intent ?? id,
    );
  } catch (error) {
    failed(error, `session ${id} is paid, and a reload of its confirmation tries again`);
    return { ...booked, recorded: false };
  }
  try {
    await markSession(id);
  } catch (error) {
    failed(error, `booking ${booking} is confirmed: send its confirmation from Beds24`);
    return booked;
  }
  await sendConfirmation(booking).catch((error: unknown) => failed(error, 'send it from Beds24'));
  return booked;
}
