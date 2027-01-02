import type { Person } from './expected.ts';

/**
 * To whom on the list of the host a response belongs. `nobody` when the host has said that it is
 * none of them. All others but `assigned` are only suggestions, or say that there is none.
 */
export type AssignmentView =
  | { kind: 'assigned'; people: Person[] }
  /** `value` stands for the household in a form. */
  | { kind: 'certain' | 'likely'; people: Person[]; value: string }
  | { kind: 'nobody' | 'several' | 'none' };
