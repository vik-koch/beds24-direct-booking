import {
  getExampleNumber,
  isValidPhoneNumber,
  parsePhoneNumberWithError,
  type CountryCode,
} from 'libphonenumber-js';
import examples from 'libphonenumber-js/mobile/examples';
import type { Answers as Kept } from '../beds24/client';
import type { GuestField, Question } from '../beds24/questions';
import type { Language, Texts } from '../content/schema';
import { fill, isDay } from './texts';

// The booking form's answers by question key: a ticked box is true, a choice its position.
export type Answers = Record<string, string | boolean>;

// A name, an at sign and a domain with a dot: what a mistyped address lacks, without rejecting an
// unusual one, which Beds24's e-mail tells.
const email = (value: string) => /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(value);

// The country the guest chose, if any.
const chosen = (answers: Answers) => {
  const country = String(answers['countrySelect'] ?? '');
  return countries.includes(country) ? (country as CountryCode) : undefined;
};

// A number of a length and a start its country's numbers have, by libphonenumber's data: with its
// country code, or written as at home in the country the guest chose. Not whether it is in use.
// Its signs stand between digits only, as libphonenumber would drop a trailing one.
const phone = (value: string, answers: Answers) =>
  /^\+?\(?\d([\d\s()./-]*\d)?$/.test(value) &&
  !/[()./-]{2}/.test(value) &&
  isValidPhoneNumber(value, chosen(answers));

// A mobile number as written from abroad in the country the guest chose, else in the region of the
// page's language: the phone fields' example and their error's.
export const phoneExample = (answers: Answers, tag: string) => {
  const region = new Intl.Locale(tag).maximize().region ?? '';
  const country = chosen(answers) ?? (countries.includes(region) ? (region as CountryCode) : 'GB');
  return getExampleNumber(country, examples)?.formatInternational() ?? '';
};

// A name has no digits; any letters and signs between them are someone's.
const name = (value: string) => !/\d/.test(value);

// ISO 3166-1's codes, which Beds24 takes as a booking's country.
export const countries = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR ' +
  'BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ ' +
  'EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW ' +
  'GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY ' +
  'KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV ' +
  'MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY ' +
  'QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG ' +
  'TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
).split(' ');

// How each of Beds24's guest fields is asked, what the browser may fill in, and the form a given
// answer must have.
export const guestInputs: Record<
  GuestField,
  { input: string; autocomplete: string; valid?: (value: string, answers: Answers) => boolean }
> = {
  title: { input: 'text', autocomplete: 'honorific-prefix' },
  firstName: { input: 'text', autocomplete: 'given-name', valid: name },
  lastName: { input: 'text', autocomplete: 'family-name', valid: name },
  email: { input: 'email', autocomplete: 'email', valid: email },
  phone: { input: 'tel', autocomplete: 'tel', valid: phone },
  mobile: { input: 'tel', autocomplete: 'mobile tel', valid: phone },
  fax: { input: 'tel', autocomplete: 'fax tel', valid: phone },
  company: { input: 'text', autocomplete: 'organization' },
  address: { input: 'text', autocomplete: 'street-address' },
  city: { input: 'text', autocomplete: 'address-level2' },
  state: { input: 'text', autocomplete: 'address-level1' },
  postcode: { input: 'text', autocomplete: 'postal-code' },
  countryText: { input: 'text', autocomplete: 'country-name' },
  countrySelect: {
    input: 'select',
    autocomplete: 'country',
    valid: (value) => countries.includes(value),
  },
  arrivalTime: {
    input: 'time',
    autocomplete: 'off',
    valid: (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value),
  },
  comments: { input: 'textarea', autocomplete: 'off' },
};

// How a question is asked: an input of that type, a dropdown, several lines or a tick box. A
// list Beds24 shows as radio buttons is a dropdown too, whose first entry undoes a choice.
export const inputOf = (question: Question) =>
  'type' in question
    ? {
        singleLineField: 'text',
        multiLineField: 'textarea',
        multipleSelect: 'select',
        multipleList: 'select',
        tickBox: 'checkbox',
        dateSelector: 'date',
      }[question.type]
    : guestInputs[question.key].input;

export const blank = (questions: Question[]): Answers =>
  Object.fromEntries(
    questions.map((question) => [
      question.key,
      'type' in question && question.type === 'tickBox' ? false : '',
    ]),
  );

// A text answer's error: missing where it must be given, or of the wrong form where it is.
const answer =
  (
    required: boolean,
    missing: string,
    valid?: (value: string, answers: Answers) => boolean,
    invalid: (answers: Answers) => string = () => missing,
  ) =>
  (value: unknown, answers: Answers) => {
    // A value not sent at all is missing, not the text "null".
    const text = typeof value === 'string' ? value : '';
    return required && text.trim() === ''
      ? missing
      : text !== '' && valid && !valid(text, answers)
        ? invalid(answers)
        : null;
  };

// Each answer's check, worded in the page's language: the error it has given all the answers, or
// null. The form checks with them, and the server again.
export function answerRules(questions: Question[], texts: Texts, { code, tag }: Language) {
  const { custom, fields } = texts.book;
  const rule = (question: Question): ((value: unknown, answers: Answers) => string | null) => {
    if (!('type' in question)) {
      const words = fields[question.key]!;
      return answer(
        question.required,
        words.missing,
        guestInputs[question.key].valid,
        'invalid' in words
          ? (answers) => fill(words.invalid, { example: phoneExample(answers, tag) })
          : undefined,
      );
    }
    const label = { question: question.label[code] };
    if (question.type === 'tickBox')
      return (value) => (question.required && !value ? fill(custom.tick, label) : null);
    const choices = question.choices?.[code];
    return answer(
      question.required,
      fill(choices ? custom.choose : custom.missing, label),
      choices
        ? (value) => /^\d+$/.test(value) && Number(value) < choices.length
        : question.type === 'dateSelector'
          ? isDay
          : undefined,
    );
  };
  return Object.fromEntries(questions.map((question) => [question.key, rule(question)]));
}

// The answers as Beds24 keeps them, once their rules have passed: a choice its text in the page's
// language, a ticked box "1", a phone number in its international form; an empty one left out.
export function keptAnswers(questions: Question[], answers: Answers, code: string): Kept {
  return Object.fromEntries(
    questions.flatMap((question) => {
      const value = answers[question.key];
      if (value === true) return [[question.key, '1']];
      if (typeof value !== 'string' || value.trim() === '') return [];
      const text =
        'type' in question
          ? (question.choices?.[code][Number(value)] ?? value.trim())
          : guestInputs[question.key].input === 'tel'
            ? parsePhoneNumberWithError(value, chosen(answers)).formatInternational()
            : value.trim();
      return [[question.key, text]];
    }),
  );
}

// What a tab keeps of its booking steps in sessionStorage, so that a guest who goes back, to
// another week or apartment or from Stripe Checkout, finds their answers again: the answers as
// typed, the tab's attempt, which frees the week its last post holds, that post's apartment and
// week, and whether the step has gone the way back for it on its own. Kept until a booking is
// paid; where the browser refuses the storage, the form starts empty.
export interface Tab {
  attempt: string;
  answers: Answers;
  posted?: string;
  tried?: string;
}
const tabKey = 'booking';

// The key an answer is kept under: a guest field's own, so that every apartment's form takes it,
// and a property's question by its kind, wording and choices, so that the same question takes it
// in any property, whichever of Beds24's slots it is in.
export const keptKey = (question: Question) =>
  'type' in question
    ? JSON.stringify([question.type, question.label, question.choices ?? null])
    : question.key;

export function keptInTab(browser: boolean): Tab {
  const fresh = { attempt: browser ? crypto.randomUUID() : '', answers: {} };
  try {
    const kept = browser && (JSON.parse(sessionStorage.getItem(tabKey) ?? 'null') as Tab | null);
    return kept && kept.attempt ? kept : fresh;
  } catch {
    return fresh;
  }
}

export function keepInTab(tab: Tab) {
  try {
    sessionStorage.setItem(tabKey, JSON.stringify(tab));
  } catch {
    // The form is sent all the same.
  }
}

export function forgetTab() {
  try {
    sessionStorage.removeItem(tabKey);
  } catch {
    // Nothing was kept.
  }
}

// The blank answers, with each kept one that the questions ask in the same kind.
export function restored(questions: Question[], kept: Answers = {}): Answers {
  const answers = blank(questions);
  for (const question of questions) {
    const value = kept[keptKey(question)];
    if (typeof value === typeof answers[question.key]) answers[question.key] = value;
  }
  return answers;
}

// The inline script that puts the kept answers into the server's fields before the page is
// painted, as restored() takes them: each field by its element's ID and kept key, a tick box by
// the state its look follows; its tick follows with the application. Beds24's wording in the keys
// cannot end the script.
export const restoreScript = (fields: [id: string, key: string, box: boolean][]) =>
  `(function(f){try{var a=JSON.parse(sessionStorage.getItem(${JSON.stringify(tabKey)})).answers;` +
  `f.forEach(function(x){var v=a[x[1]],e=document.getElementById(x[0]);if(!e)return;` +
  `if(x[2]){if(v===true)[e].concat([].slice.call(e.querySelectorAll("[data-state]")))` +
  `.forEach(function(b){b.setAttribute("data-state","checked");` +
  `if(b.getAttribute("role")==="checkbox")b.setAttribute("aria-checked","true")})}` +
  `else if(typeof v==="string")e.value=v})}catch(e){}})(${JSON.stringify(fields).replaceAll('<', '\\u003c')})`;
