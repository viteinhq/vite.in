import { m } from '#lib/paraglide/messages.js';

/** The same limits as in the database. */
export const MAX_NAME = 80;
export const MAX_NOTE = 500;
/** What a host can allow for each response. */
export const MAX_COMPANIONS = 10;

/** The possible answers in the order of the form, with their texts. */
export const RESPONSE_LABELS = {
  yes: m.response_yes,
  maybe: m.response_maybe,
  no: m.response_no
};
export type ResponseStatus = keyof typeof RESPONSE_LABELS;

export const RESPONSE_STATUS = Object.keys(RESPONSE_LABELS) as ResponseStatus[];

/** What the fields of the form contain, also when it cannot be accepted. */
export interface ResponseValues {
  name: string;
  /** Whether the person who responds is a child. */
  age?: 'adult' | 'child';
  status?: ResponseStatus;
  /** Null when the field did not contain a whole number. */
  companionAdults: number | null;
  companionChildren: number | null;
  note: string;
}
/** The fields that need a correction. */
export type ResponseProblems = Partial<
  Record<'name' | 'age' | 'status' | 'companions' | 'note', true>
>;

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
