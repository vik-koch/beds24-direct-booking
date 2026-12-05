import { alertState } from './alerts';
import { reported, told } from './beds24/cache';
import { cancelBooking } from './beds24/client';
import { confirm, handedOver, markSeen, paymentAlert } from './confirmation';
import site from './content/generated/site';
import { inventory } from './inventory';
import {
  expireSession,
  holdOf,
  markSession,
  recentSessions,
  type Hold,
  type Session,
} from './stripe';

const minute = 60;
const freed = 'A booking is cancelled now, and its week free';

// Frees a session's week, unless it was paid meanwhile: Stripe expires only an open one. A session
// expired before is freed too, so that a cancellation Beds24 refused can be tried again; the mark
// says it is done. A cancellation that fails is told the host until one is made.
export async function free(session: Session, { booking }: Hold) {
  if (session.status === 'open') await expireSession(session.id, booking);
  await cancelBooking(booking).catch((error: unknown) => {
    alertState(
      `hold ${booking}`,
      'A booking is not paid, and Beds24 has not cancelled it and freed its week: the timer ' +
        'tries again every five minutes for a day',
      freed,
      `Booking ${booking}: ${(error as Error).message}`,
    );
    throw told(error as Error);
  });
  alertState(`hold ${booking}`, null, freed, `Booking ${booking}`);
  await markSession(session.id, 'released', booking);
  // The pages show the week free again, which the cache may have taken as held.
  await inventory.renew().catch(() => undefined);
}

// The sessions whose guest did not come back (ADR 18, decision 5), ten minutes past their expiry
// time, so that a return still at work is not met. A paid one is recorded as on the return, an
// unpaid one freed. A failure is tried again on the next run until the session is 23.5 hours old;
// then the host is told to settle it, and the timer leaves it, so that its tries cross no step
// the host takes.
export async function settle() {
  const now = Date.now() / 1000;
  for (const session of await recentSessions(24 * 60 * minute)) {
    const hold = holdOf(session);
    if (!hold) continue;
    const { booking } = hold;
    const { recorded, released } = session.metadata;
    if (recorded) markSeen(booking);
    if (session.expires_at > now - 10 * minute || recorded || released) continue;
    const paid = session.payment_status === 'paid';
    if (handedOver(session)) {
      if (paid)
        paymentAlert(
          session,
          booking,
          'and the timer has stopped trying to settle it. To keep the stay, make sure in Beds24 ' +
            'that the booking is confirmed, holds this payment once on its invoice, and has had ' +
            'its confirmation sent. To give it up, refund the guest in Stripe and cancel the ' +
            'booking in Beds24',
        );
      else
        alertState(
          `hold ${booking}`,
          'A booking is not paid, and the timer has stopped trying to free it: check in Beds24 ' +
            'that it is cancelled, and cancel it if not',
          freed,
          `Booking ${booking}`,
        );
      continue;
    }
    const language = site.languages.find(({ code }) => code === hold.language) ?? site.languages[0];
    await (
      paid
        ? confirm(session.id, language).then((answer) => {
            if (answer === 'unknown')
              paymentAlert(
                session,
                booking,
                'but the payment is not recorded in Beds24: its room is on no page: ' +
                  'record the payment in Beds24 by hand',
                `room ${hold.roomId} is on no page`,
              );
          })
        : free(session, hold)
    ).catch((error: unknown) => {
      if (!reported(error))
        console.error(`Settling booking ${booking}: ${(error as Error).message}`);
    });
  }
}

// Every five minutes from the start, each run after the last has ended.
export function startSettling() {
  const run = () =>
    settle()
      .catch((error: unknown) => console.error(`Settling payments: ${(error as Error).message}`))
      .finally(() => setTimeout(run, 5 * minute * 1000));
  void run();
}
