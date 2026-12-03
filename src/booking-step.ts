import type { NextFunction, Request, Response } from 'express';
import { alert } from './alerts';
import { answerRules, keptAnswers, type Answers } from './app/answers';
import { babiesOf, fits, groupOf, guestsOf, taxed } from './app/choice';
import { addDays, address, fill, formatStay, isDay } from './app/texts';
import { cancelBooking, createBooking, offerPrice, type Charge } from './beds24/client';
import site from './content/generated/site';
import { loadTexts } from './content/generated/texts';
import type { Language } from './content/schema';
import { inventory } from './inventory';
import { free } from './settle';
import { createCheckout, heldSession, holdOf } from './stripe';

const hour = 36e5;
// Every post that reaches Beds24 holds a week until its session expires, so a client address
// makes only a few in an hour. Kept in memory, and forgotten after the hour.
const limit = 5;
const posts = new Map<string, number[]>();
const forget = () => {
  for (const [address, times] of posts)
    if (times.every((time) => Date.now() - time >= hour)) posts.delete(address);
};
const counted = (client: string) => {
  forget();
  const recent = posts.get(client)?.filter((time) => Date.now() - time < hour) ?? [];
  if (recent.length >= limit) return false;
  posts.set(client, [...recent, Date.now()]);
  // An address is forgotten an hour after its last post, also where no post comes after it.
  setTimeout(forget, hour + 1000).unref();
  return true;
};

// The hosts Angular answers for, by the rules it reads NG_ALLOWED_HOSTS with: the post names its
// host in the payment's return addresses, so it answers for no other. Unset, as in development,
// any host.
const allowed = (host: string) =>
  !process.env['NG_ALLOWED_HOSTS'] ||
  process.env['NG_ALLOWED_HOSTS']
    .split(',')
    .map((one) => one.trim())
    .some(
      (one) => one === '*' || one === host || (one.startsWith('*.') && host.endsWith(one.slice(1))),
    );

// Frees the week that the tab's last post holds.
const release = async (attempt: string) => {
  const session = await heldSession(attempt);
  const hold = session && holdOf(session);
  if (hold) await free(session, hold);
};

// Stripe Checkout's way back. Stripe fills in the session's ID only on the way to the confirmation,
// so this address names the tab's attempt instead: the week is freed, and the guest finds the step
// again.
export const cancelled = async (request: Request, response: Response, next: NextFunction) => {
  const query = new URLSearchParams(request.originalUrl.split('?')[1] ?? '');
  const attempt = query.get('cancelled');
  if (!attempt) return next();
  query.delete('cancelled');
  // The guest may try again, with the step's word that it failed.
  await release(attempt).catch((error: unknown) => {
    console.error(`A return from Stripe Checkout: ${(error as Error).message}`);
    query.set('problem', 'busy');
  });
  response.redirect(303, `${request.path}?${query}`);
};

// The booking step's form post: the week booked in Beds24, then the guest sent to pay on Stripe
// Checkout (ADR 18). Every other outcome goes back to the step, with the stay in its query and
// a problem the step words. Nothing of the guest's is logged.
export const bookingStep = (language: Language) => async (request: Request, response: Response) => {
  // Refused as Angular refuses a host it does not answer for.
  if (!allowed(new URL(`http://${request.get('host')}`).hostname))
    return void response.sendStatus(400);
  const slug = request.params['slug'];
  const apartment = site.apartments.find((one) => one.slug === slug);
  const query = new URLSearchParams(request.originalUrl.split('?')[1] ?? '');
  query.delete('problem');
  const step = address(language, 'book', slug as string);
  const back = (problem?: string) => {
    if (problem) query.set('problem', problem);
    response.redirect(303, `${step}?${query}`);
  };
  const arrival = query.get('arrival') ?? '';
  const room = await inventory().then(
    ({ rooms }) => rooms.find((one) => one.id === apartment?.roomId),
    () => null,
  );
  if (room === null) return back('busy');
  // The step itself says why it takes no booking.
  const group = groupOf(query);
  if (
    !apartment ||
    !room?.questions ||
    !isDay(arrival) ||
    group.ages.includes(null) ||
    !fits(room, apartment.slug, group)
  )
    return back();
  const ages = group.ages as number[];

  const texts = await loadTexts[language.code]();
  const { questions } = room;
  const fields = request.body as Record<string, string | undefined>;
  // The token the guest's tab sends with each post; a post without one frees nothing.
  const attempt = /^[\w-]{8,64}$/.test(fields['attempt'] ?? '')
    ? fields['attempt']!
    : crypto.randomUUID();
  const answers: Answers = Object.fromEntries(
    questions.map((question) => {
      const value = fields[`answers.${question.key}`];
      return [
        question.key,
        'type' in question && question.type === 'tickBox' ? value === '1' : value!,
      ];
    }),
  );
  const rules = answerRules(questions, texts, language);
  if (questions.some(({ key }) => rules[key](answers[key], answers))) return back('answers');
  if (!counted(request.ip ?? '')) return back('limit');

  // Babies are left out; where the room asks for no children, Beds24 counts them as adults.
  const guests = guestsOf(group);
  const stay = {
    roomId: room.id,
    arrival,
    departure: addDays(arrival, 7),
    adults: room.asksChildren ? group.adults : guests,
    children: room.asksChildren ? guests - group.adults : 0,
  };
  const what = `The booking step for room ${room.id} from ${arrival}`;
  // A guest back from Stripe Checkout by the browser's own button posts again.
  await release(attempt).catch((error: unknown) =>
    console.error(`${what}: ${(error as Error).message}`),
  );
  try {
    const price = await offerPrice(stay);
    if (price === null) return back('taken');
    const dates = new Intl.DateTimeFormat(language.tag, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    const charges: Charge[] = [
      {
        description: fill(texts.book.lines.rent, {
          apartment: apartment.name,
          stay: formatStay(dates, stay),
        }),
        qty: 1,
        amount: price,
      },
    ];
    if (room.tax)
      charges.push({
        description: texts.book.lines.tax,
        qty: taxed(room, group) * (room.tax.per === 'night' ? 7 : 1),
        amount: room.tax.amount,
      });
    const id = await createBooking(
      stay,
      ages,
      babiesOf(ages),
      keptAnswers(questions, answers, language.code),
      language.code,
      charges,
    ).catch((error: unknown) => {
      alert(
        `${what}: ${(error as Error).message}: ` +
          'if Beds24 has a new booking of this stay from the API, without a payment and over an ' +
          'hour old, cancel it: a younger one may be a guest who is paying',
      );
      return null;
    });
    if (id === null) return back('busy');
    if (id === 'taken') return back('taken');
    const origin = `${request.protocol}://${request.get('host')}`;
    const cancel = new URLSearchParams(query);
    cancel.set('cancelled', attempt);
    const url = await createCheckout({
      hold: {
        booking: id,
        roomId: room.id,
        arrival,
        adults: group.adults,
        ages,
        attempt,
        language: language.code,
      },
      currency: room.currency,
      charges,
      language: language.tag,
      email: answers['email'] as string,
      success: origin + address(language, 'confirmation'),
      cancel: `${origin}${step}?${cancel}`,
    }).catch(async (error: unknown) => {
      console.error(`${what}: ${(error as Error).message}`);
      await cancelBooking(id).catch(() =>
        alert(`Booking ${id} is held without a checkout: cancel it in Beds24`),
      );
      return null;
    });
    if (!url) return back('busy');
    // Every page shows the week held from now, the step too if the guest comes back to it.
    void inventory.renew().catch(() => undefined);
    response.redirect(303, url);
  } catch (error) {
    console.error(`${what}: ${(error as Error).message}`);
    back('busy');
  }
};
