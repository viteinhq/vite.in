import type { Person } from './expected.ts';
import type { Locale } from './paraglide/runtime.js';

/** Somebody whom the form of a household offers to choose. */
export interface PersonOption extends Omit<Person, 'name'> {
  /** What stands for the person in the form. */
  value: string;
  /** Missing for somebody who was added to the response without one. */
  name: string | null;
  checked: boolean;
}

/** The names of a household as its invitation greets them, such as `Anna, Ben und Mia`. */
export const greetingNames = (people: Pick<Person, 'name'>[], locale: Locale): string =>
  new Intl.ListFormat(locale).format(people.map(({ name }) => name));
