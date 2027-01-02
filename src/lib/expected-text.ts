import {
  countAges,
  MAX_EXPECTED,
  MAX_HOUSEHOLDS,
  MAX_NAME,
  MAX_PEOPLE,
  type LineProblem,
  type Person
} from './expected.ts';
import { m } from './paraglide/messages.js';
import { peopleText } from './response.ts';

// What pages say about the list of expected guests.

export const personLabel = ({ name, isChild }: Person) =>
  isChild ? m.expected_child({ name }) : name;
export const householdLabel = (people: Person[]) => people.map(personLabel).join(', ');

/** The adults and children in some households. */
export const householdsPeople = (households: { people: Person[] }[]) =>
  peopleText(countAges(households.flatMap(({ people }) => people)));

const PROBLEMS: Record<LineProblem, () => string> = {
  missing: m.expected_problem_missing,
  long: () => m.expected_problem_long({ max: MAX_NAME }),
  plus: m.expected_problem_plus,
  bullet: m.expected_problem_bullet,
  people: () => m.expected_problem_people({ max: MAX_PEOPLE }),
  households: () => m.expected_problem_households({ max: MAX_HOUSEHOLDS }),
  all: () => m.expected_problem_all({ max: MAX_EXPECTED })
};
export const problemText = (problem: LineProblem) => PROBLEMS[problem]();
