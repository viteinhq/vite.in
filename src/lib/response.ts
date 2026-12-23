import { m } from '#lib/paraglide/messages.js';

/** The same limits as in the database. */
export const MAX_NAME = 80;
export const MAX_NOTE = 500;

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
  status?: ResponseStatus;
  note: string;
}
/** The fields that need a correction. */
export type ResponseProblems = Partial<Record<keyof ResponseValues, true>>;
