import type { Person } from '#lib/expected.ts';
import type { ResponseValues } from '#lib/response.ts';
import type { ResponseInput } from './db/responses.ts';
import { readResponse } from './response-form.ts';

const FIELDS = [
  ...['status', 'age', 'companion_adults', 'companion_children', 'adult_names', 'child_names']
];

/**
 * Reads what a host enters about a guest, in the same way as the form of a guest. A note and answers
 * only come from guests, so they are never read here. `known` is what the host cannot change.
 */
export function readGuest(form: FormData, known?: Pick<ResponseInput, 'guestName' | 'isChild'>) {
  const own = new FormData();
  for (const name of known ? FIELDS : ['name', ...FIELDS]) {
    const value = form.get(name);
    if (typeof value === 'string') own.set(name, value);
  }
  if (known) {
    own.set('name', known.guestName);
    own.set('age', known.isChild ? 'child' : 'adult');
  }
  return readResponse(own);
}

/**
 * What the form contains for a household that answers together. The first adult gives the response
 * its name, or the first child when there are only children. Whether they come is left open.
 */
export function guestFrom(people: Person[]): ResponseValues {
  const own = people.find(({ isChild }) => !isChild) ?? people[0];
  const others = people.filter((person) => person !== own);
  const namesOf = (isChild: boolean) =>
    others.filter((person) => person.isChild === isChild).map(({ name }) => name);
  const [adults, children] = [namesOf(false), namesOf(true)];
  return {
    name: own?.name ?? '',
    age: own?.isChild ? 'child' : 'adult',
    companionAdults: String(adults.length),
    companionChildren: String(children.length),
    adultNames: adults.join('\n'),
    childNames: children.join('\n'),
    answers: {},
    note: ''
  };
}
