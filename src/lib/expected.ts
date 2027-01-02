import { MAX_NAME } from './response.ts';

// The list of people whom a host expects. A household is who responds together.

export const MAX_HOUSEHOLDS = 200;
export const MAX_EXPECTED = 500;
/** The most people of one household. The same limit as in the database. */
export const MAX_PEOPLE = 10;
/**
 * The most characters of a text with a list. The longest list needs about 46,000: every name with 80
 * characters, every person a child, and a bullet in front of every line.
 */
export const MAX_LIST = 50_000;

export interface Person {
  name: string;
  isChild: boolean;
}
export interface StoredPerson extends Person {
  id: string;
}
export interface Household {
  id: string;
  people: StoredPerson[];
}

/** Why a name cannot be on the list. */
export type NameProblem = 'missing' | 'long' | 'plus' | 'bullet';
/** Why a line cannot be added: too many people in it, or too many on the whole list with it. */
export type LineProblem = NameProblem | 'people' | 'households' | 'all';

export interface ListSize {
  households: number;
  people: number;
}

/** What somebody has entered for one person, also when it cannot be accepted. */
export interface PersonValues {
  name: string;
  age?: 'adult' | 'child';
}

/** Adults and children among some people. */
export function countAges(people: Pick<Person, 'isChild'>[]) {
  const children = people.filter(({ isChild }) => isChild).length;
  return { adults: people.length - children, children };
}

export { MAX_NAME };
