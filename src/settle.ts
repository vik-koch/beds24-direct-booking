import { alert, alertState } from './alerts';
import { cancelBooking } from './beds24/client';
import { confirm, unrecorded } from './confirmation';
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
const freed = (booking: number) => `Booking ${booking} is cancelled now, and its week free`;

// Frees a session's week, unless it was paid meanwhile: Stripe expires only an open one. A session
// expired before is freed too, so that a cancellation Beds24 refused can be tried again; the mark
// says it is done.
export async function free(session: Session, { booking }: Hold) {
  if (session.status === 'open') await expireSession(session.id, booking);
  await cancelBooking(booking);
  await markSession(session.id, 'released', booking);
  alertState(`hold ${booking}`, null, freed(booking));
  // The pages show the week free again, which the cache may have taken as held.
  await inventory.renew().catch(() => undefined);
}

// The sessions whose guest did not come back (ADR 18, decision 5), ten minutes past their expiry
// time, so that a return still at work is not met. A paid one is recorded as on the return, an
// unpaid one freed. A failure is told the host and tried again on the next run, for as long as
// the session is a day old; in its last half hour the host is told that the timer gives up.
export async function settle() {
  const now = Date.now() / 1000;
  for (const session of await recentSessions(24 * 60 * minute)) {
    const hold = holdOf(session);
    const { recorded, released } = session.metadata;
    if (!hold || session.expires_at > now - 10 * minute || recorded || released) continue;
    const { booking } = hold;
    const last = session.created < now - 23.5 * 60 * minute;
    const language = site.languages.find(({ code }) => code === hold.language) ?? site.languages[0];
    await (
      session.payment_status === 'paid'
        ? confirm(session.id, language).then((answer) => {
            if (answer === 'unknown')
              unrecorded(
                session,
                booking,
                `room ${hold.roomId} is on no page: record the payment in Beds24 by hand`,
              );
            else if (!answer.recorded && last)
              alert(
                `Booking ${booking}'s payment is still not recorded in Beds24, and the timer ` +
                  'stops trying within half an hour: record it in Beds24 by hand, or refund ' +
                  'the guest in Stripe',
              );
          })
        : free(session, hold).catch((error: unknown) => {
            alertState(
              `hold ${booking}`,
              `Booking ${booking} is not paid, and the timer cannot cancel it in Beds24 and ` +
                'free its week: it tries again every five minutes for a day',
              freed(booking),
              (error as Error).message,
            );
            if (last)
              alert(
                `Booking ${booking} is still held without a payment, and the timer stops ` +
                  'trying within half an hour: cancel it in Beds24',
              );
          })
    ).catch((error: unknown) =>
      console.error(`Settling booking ${booking}: ${(error as Error).message}`),
    );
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
