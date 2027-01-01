import { error, fail } from '@sveltejs/kit';
import { MAX_PEOPLE, type NameProblem, type PersonValues } from '#lib/expected.ts';
import { may } from '#lib/event-rules.ts';
import { requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import {
  addPerson,
  changePeople,
  listExpected,
  mergeHouseholds,
  splitPerson
} from '#lib/server/db/expected.ts';
import {
  idFrom,
  readPersonFields,
  readText,
  requireRight,
  resultOf
} from '#lib/server/expected-page.ts';
import { stateOfPeople } from '#lib/server/expected-state.ts';
import { finish, type Done } from '#lib/server/host-page.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** In the value of an option, between the ID of a household and its state. */
const SEPARATOR = '.';
/** The fields of somebody new. Those of all others end with their ID. */
const NEW = 'new';

export const load: PageServerLoad = async (event) => {
  const { hosted } = await requireHost(event, event.params.public_id);
  const id = idFrom(event);
  const households = await listExpected(getDatabase(), hosted.id);
  const found = households.find((it) => it.id === id);
  // Perhaps another device has removed it since the list was opened.
  if (!found) finish(event, 'gone', 'expected');
  const { people } = found;
  return {
    ...{ id, people },
    state: stateOfPeople(people),
    canExpect: may('expect', hosted.phase),
    others: households
      .filter((it) => it.id !== id && it.people.length + people.length <= MAX_PEOPLE)
      .map((it) => ({
        ...{ id: it.id, people: it.people },
        value: it.id + SEPARATOR + stateOfPeople(it.people)
      }))
  };
};

/** What every form here begins with. */
async function read(event: RequestEvent) {
  const form = await readForm(event.request);
  const right = await requireRight(event);
  return { form, right, id: idFrom(event), state: readText(form, 'state') };
}

/** Leads to the list, or returns why nothing is stored. */
function conclude<Reason extends string>(event: RequestEvent, result: Reason | 'changed' | 'gone') {
  if (result === 'changed' || result === 'gone') finish(event, result as Done, 'expected');
  return result as Exclude<Reason, 'changed' | 'gone'>;
}

export const actions: Actions = {
  /** Changes names and ages. */
  people: async (event) => {
    const { form, right, id, state } = await read(event);
    const values: Record<string, PersonValues> = {};
    const problems: Record<string, NameProblem> = {};
    const people = [];
    for (const field of form.keys()) {
      const personId = field.slice('name_'.length);
      if (!field.startsWith('name_') || !isUuid(personId)) continue;
      const read = readPersonFields(form, personId);
      if (!read) continue;
      values[personId] = read.values;
      if (read.problem) problems[personId] = read.problem;
      people.push({ ...read.person, id: personId });
    }
    const part = 'people' as const;
    // Keeps the state, so that the corrected form is still about what the host has seen.
    if (Object.keys(problems).length > 0) return fail(400, { part, state, values, problems });
    const reason = conclude(
      event,
      resultOf(event, await changePeople(getDatabase(), right, id, state, people))
    );
    return fail(409, { part, reason, values });
  },

  /** Adds somebody to this household. */
  add: async (event) => {
    const { form, right, id, state } = await read(event);
    const read_ = readPersonFields(form, NEW);
    if (!read_) error(400);
    const { person, values: added, problem } = read_;
    const part = 'add' as const;
    if (problem) return fail(400, { part, state, added, addedProblem: problem });
    const reason = conclude(
      event,
      resultOf(event, await addPerson(getDatabase(), right, id, state, person))
    );
    return fail(409, { part, reason, added, state: reason === 'outdated' ? undefined : state });
  },

  /** Makes one household of this and another one. */
  merge: async (event) => {
    const { form, right, id, state } = await read(event);
    const [other = '', otherState] = (readText(form, 'other') ?? '').split(SEPARATOR);
    const part = 'merge' as const;
    if (!isUuid(other)) return fail(400, { part, state, mergeProblem: true });
    const reason = conclude(
      event,
      resultOf(
        event,
        await mergeHouseholds(
          ...([getDatabase(), right] as const),
          ...([
            { id, state },
            { id: other, state: otherState }
          ] as const)
        )
      )
    );
    return fail(409, { part, reason, other });
  },

  /** Gives somebody a household of their own. */
  split: async (event) => {
    const { form, right, state } = await read(event);
    const person = form.get('person');
    if (!isUuid(person)) error(400);
    const reason = conclude(
      event,
      resultOf(event, await splitPerson(getDatabase(), right, person, state))
    );
    return fail(409, { part: 'split' as const, reason });
  }
};
