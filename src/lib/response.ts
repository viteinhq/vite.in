import { m } from '#lib/paraglide/messages.js';
import type { AnswerProblems, Answers } from './question.ts';
import type { ResponseStatus } from './response-rules.ts';

/** The same limits as in the database. */
export const MAX_NAME = 80;
export const MAX_NOTE = 500;
/** What a host can allow for each response. */
export const MAX_COMPANIONS = 10;

/** The possible answers with their texts. */
export const RESPONSE_LABELS: Record<ResponseStatus, () => string> = {
  yes: m.response_yes,
  maybe: m.response_maybe,
  no: m.response_no
};

/** What the fields of the form contain, also when it cannot be accepted. */
export interface ResponseValues {
  name: string;
  /** Whether the person who responds is a child. */
  age?: 'adult' | 'child';
  status?: ResponseStatus;
  /** As entered, also when it is not a whole number. */
  companionAdults: string;
  companionChildren: string;
  /** One in each line. */
  adultNames: string;
  childNames: string;
  answers: Answers;
  note: string;
  /** Who of a household comes, see `PersonOption`. Only in its own form. */
  people?: string[];
}
/** The fields that need a correction. */
export interface ResponseProblems {
  name?: true;
  age?: true;
  /** `unavailable` for an answer that this guest can no longer choose. */
  status?: 'missing' | 'unavailable';
  companions?: true;
  /** A household has chosen nobody, or more people than are possible. */
  people?: 'missing' | 'crowded';
  adultNames?: 'many' | 'long';
  childNames?: 'many' | 'long';
  answers?: AnswerProblems;
  note?: true;
}

/** Reads a whole number. Null for everything else, and 0 for an empty text. */
export function parseCount(text: string): number | null {
  if (!text) return 0;
  return /^\d{1,3}$/.test(text) ? Number(text) : null;
}

type CompanionValues = Pick<ResponseValues, 'companionAdults' | 'companionChildren'>;

/** Whether a form contains two whole numbers that are not too large together. */
export function fitsCompanions(values: CompanionValues, max: number): boolean {
  const adults = parseCount(values.companionAdults);
  const children = parseCount(values.companionChildren);
  return adults !== null && children !== null && adults + children <= max;
}

/** A number of persons. */
export interface People {
  adults: number;
  children: number;
}

export const peopleText = ({ adults, children }: People) =>
  `${m.adult_count({ count: adults })}, ${m.child_count({ count: children })}`;

interface Counted {
  isChild: boolean;
  status: ResponseStatus;
  companionAdults: number;
  companionChildren: number;
}

/** The persons of one response, together with the one who responds. */
export const peopleOf = (response: Counted): People => ({
  adults: response.companionAdults + (response.isChild ? 0 : 1),
  children: response.companionChildren + (response.isChild ? 1 : 0)
});

/** Adds up the persons who come or may come, and the responses of those who do not. */
export function countPeople(responses: Counted[]) {
  const sum = (status: ResponseStatus) =>
    responses
      .filter((response) => response.status === status)
      .map(peopleOf)
      .reduce(
        (total, { adults, children }) => ({
          adults: total.adults + adults,
          children: total.children + children
        }),
        { adults: 0, children: 0 }
      );
  return {
    yes: sum('yes'),
    maybe: sum('maybe'),
    no: responses.filter(({ status }) => status === 'no').length
  };
}
