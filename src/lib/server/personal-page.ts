import { companionLimit, companionsAllowed, statusChoices } from '#lib/response-rules.ts';
import type { ResponseProblems } from '#lib/response.ts';
import type { requirePersonal } from './access.ts';
import { stateOfPeople } from './expected-state.ts';
import { isAlone, personOptions, type Group } from './household-response.ts';

// What the pages of a household have in common.

type Personal = Awaited<ReturnType<typeof requirePersonal>>;

/** The household, and who of it is in its response. */
export const groupOf = ({ people, own }: Personal): Group => ({
  people,
  stored: own && { status: own.response.status, members: own.members }
});

/** The event for this household. A household of several people comes as it is listed. */
export const invitationOf = ({ event, people }: Personal) => ({
  ...event,
  maxCompanions: companionsAllowed(event.maxCompanions, people.length)
});

/** What the form of a household needs, for its first response and for every change. */
export function householdForm(found: Personal) {
  const group = groupOf(found);
  const rules = invitationOf(found);
  const own = found.own?.response;
  return {
    household: { people: personOptions(group), alone: isAlone(group) },
    /** Part of the form. So nobody responds for people whom it has not shown. */
    peopleState: stateOfPeople(found.people),
    maxCompanions: companionLimit(rules, own),
    choices: statusChoices(rules, own)
  };
}

/** The problem that the database has found in the form of a household, at its field. */
export function withProblem(
  problems: ResponseProblems,
  found: 'nobody' | 'crowded' | 'unavailable',
  group: Group
): ResponseProblems {
  if (found === 'unavailable') return { ...problems, status: 'unavailable' };
  if (found === 'nobody') return { ...problems, people: 'missing' };
  return isAlone(group) ? { ...problems, companions: true } : { ...problems, people: 'crowded' };
}
