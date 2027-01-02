// What a guest can answer, for the pages and for the code of the database. So nothing here has a text.

/** The possible answers in the order of the form. */
export const RESPONSE_STATUS = ['yes', 'maybe', 'no'] as const;
export type ResponseStatus = (typeof RESPONSE_STATUS)[number];

/** What the host allows at the moment. */
export interface ResponseRules {
  maxCompanions: number;
  allowMaybe: boolean;
  /** The host takes no more responses. Guests can still decline. */
  paused: boolean;
}
/** What the response already contains, if it exists. */
interface Stored {
  status: ResponseStatus;
  companionAdults: number;
  companionChildren: number;
}

/**
 * The answers that a guest can choose. What is stored stays possible, also when the host has
 * switched it off since.
 */
export const statusChoices = (rules: ResponseRules, stored?: Stored): ResponseStatus[] =>
  RESPONSE_STATUS.filter((status) => {
    if (status === stored?.status) return true;
    if (rules.paused) return stored !== undefined && status === 'no';
    return status !== 'maybe' || rules.allowMaybe;
  });

/**
 * How many people may come along with somebody who responds. A household of several people comes as
 * the host has listed it, and brings nobody else. `household` is the number of its people, for a
 * response over its personal link.
 */
export const companionsAllowed = (maxCompanions: number, household?: number): number =>
  household !== undefined && household > 1 ? household - 1 : maxCompanions;

/** How many people a guest can bring. Never fewer than are stored. */
export function companionLimit(rules: ResponseRules, stored?: Stored): number {
  const already = stored ? stored.companionAdults + stored.companionChildren : 0;
  return rules.paused ? already : Math.max(rules.maxCompanions, already);
}
