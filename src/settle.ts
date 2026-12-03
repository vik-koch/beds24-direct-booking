import { alert } from './alerts';
import { cancelBooking } from './beds24/client';
import { confirm } from './confirmation';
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

// Frees a session's week, unless it was paid meanwhile: Stripe expires only an open one. A session
// expired before is freed too, so that a cancellation Beds24 refused can be tried again; the mark
// says it is done.
export async function free(session: Session, { booking }: Hold) {
  if (session.status === 'open') await expireSession(session.id, booking);
  await cancelBooking(booking);
  await markSession(session.id, 'released', booking);
  // The pages show the week free again, which the cache may have taken as held.
  await inventory.renew().catch(() => undefined);
}

// The sessions whose guest did not come back (ADR 18, decision 5), ten minutes past their expiry
// time, so that a return still at work is not met. A paid one is recorded as on the return, an
// unpaid one freed. A failure is logged and tried again on the next run, for as long as the
// session is a day old.
export async function settle() {
  const due = Date.now() / 1000 - 10 * minute;
  for (const session of await recentSessions(24 * 60 * minute)) {
    const hold = holdOf(session);
    const { recorded, released } = session.metadata;
    if (!hold || session.expires_at > due || recorded || released) continue;
    const language = site.languages.find(({ code }) => code === hold.language) ?? site.languages[0];
    await (
      session.payment_status === 'paid'
        ? confirm(session.id, language).then((answer) => {
            if (answer === 'unknown')
              alert(
                `Settling booking ${hold.booking}: room ${hold.roomId} is on no page: ` +
                  'record its payment in Beds24',
              );
          })
        : free(session, hold)
    ).catch((error: unknown) =>
      console.error(`Settling booking ${hold.booking}: ${(error as Error).message}`),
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
