import type { AssignmentView } from '#lib/assignment.ts';
import type { Household } from '#lib/expected.ts';
import { isUuid } from '#lib/uuid.ts';
import type { ListOfHost, Pair } from './db/assignments.ts';
import { readText } from './expected-page.ts';
import { stateOfPeople } from './expected-state.ts';

// What the pages that assign responses to households have in common.

/** In the value of an option, between the ID of a household and its state. */
const SEPARATOR = '.';

/** A household as a value in a form. It also says whom the host has seen in it. */
export const valueOf = ({ id, people }: Household): string =>
  id + SEPARATOR + stateOfPeople(people);

/** Reads such a value. Undefined for every other text. */
export function readHousehold(form: FormData): { id: string; state: string } | undefined {
  const [id, state = ''] = (readText(form, 'household') ?? '').split(SEPARATOR);
  return isUuid(id) ? { id, state } : undefined;
}

/** What a row of the list says. Undefined while the host has no list. */
export function viewOf(
  response: { id: string; householdId: string | null; notOnList: boolean; isPersonal?: boolean },
  { households, suggestions }: ListOfHost
): AssignmentView | undefined {
  if (households.size === 0) return undefined;
  if (response.notOnList) return { kind: 'nobody' };
  const assigned = households.get(response.householdId ?? '');
  if (assigned) {
    return { kind: response.isPersonal ? 'personal' : 'assigned', people: assigned.people };
  }
  const suggestion = suggestions.get(response.id);
  if (!suggestion) return { kind: 'none' };
  const household = households.get(suggestion.households[0] ?? '');
  if (suggestion.level === 'several' || !household) return { kind: 'several' };
  return { kind: suggestion.level, people: household.people, value: valueOf(household) };
}

// All certain pairs of a page stand in one field: 500 of them need 37 KB, and a field for each would
// be too many. Neither of the signs has to be encoded in a form.
const BETWEEN_PAIRS = '_';
/** As many as an event has responses. */
const MAX_PAIRS = 500;

export const writePairs = (pairs: Pair[]): string =>
  pairs.map((it) => it.response + SEPARATOR + it.household).join(BETWEEN_PAIRS);

/** Undefined when the text is not one that `writePairs` has written. */
export function readPairs(text: string): Pair[] | undefined {
  const parts = text.split(BETWEEN_PAIRS, MAX_PAIRS + 1);
  if (parts.length > MAX_PAIRS) return undefined;
  const pairs: Pair[] = [];
  for (const part of parts) {
    const [response, household, ...rest] = part.split(SEPARATOR, 3);
    if (!isUuid(response) || !isUuid(household) || rest.length > 0) return undefined;
    pairs.push({ response, household });
  }
  return pairs;
}
