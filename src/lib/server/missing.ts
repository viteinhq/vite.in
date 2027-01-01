import type { ResponseStatus } from '#lib/response-rules.ts';
import { peopleOf } from '#lib/response.ts';
import type { Suggestion } from './matching.ts';

// Who on the list of the host is still missing, and for how many people the host has to plan. Only
// the host sees any of this.

/** What counts of a response. */
export interface Answer {
  id: string;
  guestName: string;
  isChild: boolean;
  status: ResponseStatus;
  companionAdults: number;
  companionChildren: number;
  /** Has not agreed to the date as it is now. */
  unconfirmed: boolean;
  addedByHost: boolean;
  householdId: string | null;
}

/** `probable` while the host has not said whether a suggested response belongs to the household. */
export const GROUPS = ['open', 'probable', 'maybe', 'unconfirmed'] as const;
export type Group = (typeof GROUPS)[number];

export interface Entry<Household> {
  household: Household;
  /** The responses because of which it is in its group, the oldest one first. */
  answers: Answer[];
  /** Nothing but a response that fits to other households as well leads to this one. */
  isOneOfSeveral: boolean;
}

interface Given<Household> {
  households: Household[];
  answers: Answer[];
  suggestions: Map<string, Suggestion>;
}

const count = (answers: Answer[]) =>
  answers.reduce((sum, answer) => {
    const { adults, children } = peopleOf(answer);
    return sum + adults + children;
  }, 0);

function addTo(map: Map<string, Answer[]>, key: string, answer: Answer): void {
  const found = map.get(key);
  if (found) found.push(answer);
  else map.set(key, [answer]);
}

/**
 * Puts every household in the one group that applies. A household whose responses are all a no or a
 * confirmed yes is in none. `loose` are the responses without a household that are still undecided.
 *
 * `silenceIsNo` once the deadline is over and no response counts as a no.
 */
export function sortOut<Household extends { id: string; people: unknown[] }>(
  { households, answers, suggestions }: Given<Household>,
  silenceIsNo: boolean
) {
  const assigned = new Map<string, Answer[]>();
  /** Suggestions that lead to one household, and those that leave a choice. */
  const clear = new Map<string, Answer[]>();
  const unclear = new Map<string, Answer[]>();
  for (const answer of answers) {
    if (answer.householdId) addTo(assigned, answer.householdId, answer);
    const suggestion = suggestions.get(answer.id);
    const target = suggestion?.level === 'several' ? unclear : clear;
    for (const id of suggestion?.households ?? []) addTo(target, id, answer);
  }

  const groups: Record<Group, Entry<Household>[]> = {
    ...{ open: [], probable: [], maybe: [], unconfirmed: [] }
  };
  for (const household of households) {
    const put = (group: Group, answers: Answer[], isOneOfSeveral = false) =>
      groups[group].push({ household, answers, isOneOfSeveral });
    const own = assigned.get(household.id);
    if (own) {
      const unconfirmed = own.filter((it) => it.unconfirmed);
      const maybe = own.filter(({ status }) => status === 'maybe');
      if (unconfirmed.length > 0) put('unconfirmed', unconfirmed);
      else if (maybe.length > 0) put('maybe', maybe);
      continue;
    }
    const [one, several] = [clear.get(household.id), unclear.get(household.id)];
    if (one) put('probable', one);
    else if (several) put('probable', several, true);
    else put('open', []);
  }

  const isSure = (it: Answer) => it.status === 'yes' && !it.unconfirmed;
  const sure = count(answers.filter(isSure));
  const perhaps = count(answers.filter((it) => it.status !== 'no' && !isSure(it)));
  const expected = silenceIsNo ? 0 : countSilent(households, groups, suggestions);
  const loose = answers.filter((it) => !it.householdId);
  return {
    groups,
    loose: {
      unconfirmed: loose.filter((it) => it.unconfirmed),
      maybe: loose.filter((it) => it.status === 'maybe' && !it.unconfirmed)
    },
    /** Who has agreed to the date as it is now. */
    sure,
    /** Together with everybody who may still come. Rather too many than too few. */
    most: sure + perhaps + expected
  };
}

/**
 * The people on the list from whom nothing has arrived, as far as one can tell. A response that fits
 * to several households counts on its own, so the smallest one of them is left out.
 */
function countSilent<Household extends { id: string; people: unknown[] }>(
  households: Household[],
  { open, probable }: Record<Group, Entry<Household>[]>,
  suggestions: Map<string, Suggestion>
): number {
  const sizes = new Map(households.map(({ id, people }) => [id, people.length]));
  const unclear = new Set(
    probable.filter((it) => it.isOneOfSeveral).map(({ household }) => household.id)
  );
  const leftOut = new Set<string>();
  for (const { level, households } of suggestions.values()) {
    // A household that is settled counts as nobody here. So it is the smallest one already.
    if (level !== 'several' || !households.every((id) => unclear.has(id))) continue;
    const [smallest] = households.toSorted((a, b) => (sizes.get(a) ?? 0) - (sizes.get(b) ?? 0));
    if (smallest) leftOut.add(smallest);
  }
  const silent = [...unclear].filter((id) => !leftOut.has(id));
  return (
    open.reduce((sum, { household }) => sum + household.people.length, 0) +
    silent.reduce((sum, id) => sum + (sizes.get(id) ?? 0), 0)
  );
}
