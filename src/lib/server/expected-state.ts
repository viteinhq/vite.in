import type { StoredPerson } from '#lib/expected.ts';
import { digest } from './response-state.ts';

/**
 * The state of a household as a short text for a hidden field, for the same reason as the one of a
 * response. It tells nothing about the people, and it is no secret.
 */
export const stateOfPeople = (people: StoredPerson[]): string =>
  digest(people.map(({ id, name, isChild }) => [id, name, isChild]));

/** Reads it from the form of a guest. One that is missing belongs to no household. */
export function readPeopleState(form: FormData): string {
  const value = form.get('people_state');
  return typeof value === 'string' ? value : '';
}
