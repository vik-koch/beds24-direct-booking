import type { Request, Response } from 'express';
import { answerRules, keptAnswers, type Answers } from './app/answers';
import { groupOf, taxed } from './app/choice';
import { addDays, address, fill, formatStay, isDay } from './app/texts';
import { cancelBooking, createBooking, offerPrice, type Charge } from './beds24/client';
import site from './content/generated/site';
import { loadTexts } from './content/generated/texts';
import type { Language } from './content/schema';
import { inventory } from './inventory';
import { createCheckout } from './stripe';

const hour = 36e5;
// Every post that reaches Beds24 holds a week until its session expires, so a client address
// makes only a few in an hour. Kept in memory, and forgotten after the hour.
const limit = 5;
const posts = new Map<string, number[]>();
const counted = (client: string) => {
  const now = Date.now();
  for (const [address, times] of posts)
    if (times.every((time) => now - time >= hour)) posts.delete(address);
  const recent = posts.get(client)?.filter((time) => now - time < hour) ?? [];
  if (recent.length >= limit) return false;
  posts.set(client, [...recent, now]);
  return true;
};

// The booking step's form post: the week booked in Beds24, then the guest sent to pay on Stripe
// Checkout (ADR 18). Every other outcome goes back to the step, with the stay in its query and
// a problem the step words. Nothing of the guest's is logged.
export const bookingStep = (language: Language) => async (request: Request, response: Response) => {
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
  if (!apartment || !room?.questions || !isDay(arrival)) return back();

  const texts = await loadTexts[language.code]();
  const { questions } = room;
  const fields = request.body as Record<string, string | undefined>;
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

  // Where the room asks for no children, Beds24 counts them as adults.
  const group = groupOf(query);
  const stay = {
    roomId: room.id,
    arrival,
    departure: addDays(arrival, 7),
    adults: room.asksChildren ? group.adults : group.adults + group.children,
    children: room.asksChildren ? group.children : 0,
  };
  const what = `The booking step for room ${room.id} from ${arrival}`;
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
        qty: taxed(room, group.adults, group.children) * (room.tax.per === 'night' ? 7 : 1),
        amount: room.tax.amount,
      });
    const id = await createBooking(
      stay,
      keptAnswers(questions, answers, language.code),
      language.code,
      charges,
    );
    if (id === 'taken') return back('taken');
    const origin = `${request.protocol}://${request.get('host')}`;
    const url = await createCheckout({
      booking: id,
      currency: room.currency,
      charges,
      locale: language.code,
      success: origin + address(language, 'confirmation'),
      cancel: `${origin}${address(language, 'apartment', slug as string)}?${query}#booking`,
    }).catch(async (error: unknown) => {
      console.error(`${what}: ${(error as Error).message}`);
      await cancelBooking(id).catch(() =>
        console.error(`Booking ${id} is held without a checkout: cancel it in Beds24`),
      );
      return null;
    });
    if (!url) return back('busy');
    response.redirect(303, url);
  } catch (error) {
    console.error(`${what}: ${(error as Error).message}`);
    back('busy');
  }
};
