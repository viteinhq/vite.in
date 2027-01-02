import { error, fail } from '@sveltejs/kit';
import { MAX_PEOPLE, type NameProblem, type PersonValues } from '#lib/expected.ts';
import { personLabel } from '#lib/expected-text.ts';
import { may } from '#lib/event-rules.ts';
import { readCheckbox } from '#lib/form-text.ts';
import { requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { addPerson, changePeople, mergeHouseholds, splitPerson } from '#lib/server/db/expected.ts';
import { readListWithLinks } from '#lib/server/db/guest-links.ts';
import {
  idFrom,
  readPersonFields,
  readText,
  requireRight,
  resultOf
} from '#lib/server/expected-page.ts';
import { stateOfPeople } from '#lib/server/expected-state.ts';
import { finish } from '#lib/server/host-page.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** In the value of an option, between the ID of a household and its state. */
const SEPARATOR = '.';
/** The fields of somebody new. Those of all others end with their ID. */
const NEW = 'new';

export const load: PageServerLoad = async (event) => {
  const { hosted } = await requireHost(event, event.params.public_id);
  const id = idFrom(event);
  const { households, links } = await readListWithLinks(getDatabase(), hosted.id);
  const found = households.find((it) => it.id === id);
  // Perhaps another device has removed it since the list was opened. After a form with names, this
  // page shows them, so that they are not lost. All other forms have led to the list already.
  if (!found && event.request.method !== 'POST') finish(event, 'gone', 'expected');
  const people = found?.people ?? [];
  return {
    ...{ id, people, isGone: !found },
    state: stateOfPeople(people),
    /** Guests with a personal link of this household see its names. */
    hasLinks: links.has(id),
    /** Merging revokes the links of both. */
    anyLinks: links.size > 0,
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

/** Names as the host has typed them, as a line for the list. */
const lineOf = (people: PersonValues[]) =>
  people.map(({ name, age }) => personLabel({ name, isChild: age === 'child' })).join(' + ');

/** Leads to the list, or returns why nothing is stored. */
function conclude<Reason extends string>(
  event: RequestEvent,
  result: Reason | 'changed' | 'ended' | 'ended_only' | 'elsewhere' | 'gone'
) {
  if (result === 'ended') finish(event, 'links_ended', 'expected');
  if (result === 'ended_only') finish(event, 'links_ended_only', 'expected');
  if (result === 'elsewhere') finish(event, 'links_ended_elsewhere', 'expected');
  if (result === 'gone') finish(event, 'gone', 'expected');
  return concludeNames(event, result);
}
/** The same for a form with names. They come back also when the household is gone. */
function concludeNames<Reason extends string>(event: RequestEvent, result: Reason | 'changed') {
  if (result === 'changed') finish(event, 'changed', 'expected');
  return result as Exclude<Reason, 'changed'>;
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
    const typed = lineOf(Object.values(values));
    // Keeps the state, so that the corrected form is still about what the host has seen.
    if (Object.keys(problems).length > 0) {
      return fail(400, { part, state, values, problems, typed });
    }
    const reason = concludeNames(
      event,
      resultOf(event, await changePeople(getDatabase(), right, id, state, people))
    );
    return fail(409, { part, reason, values, typed });
  },

  /** Adds somebody to this household. */
  add: async (event) => {
    const { form, right, id, state } = await read(event);
    const read_ = readPersonFields(form, NEW);
    if (!read_) error(400);
    const { person, values: added, problem } = read_;
    const part = 'add' as const;
    const typed = lineOf([added]);
    if (problem) return fail(400, { part, state, added, addedProblem: problem, typed });
    const reason = concludeNames(
      event,
      resultOf(event, await addPerson(getDatabase(), right, id, state, person))
    );
    return fail(409, {
      ...{ part, reason, added, typed, state: reason === 'outdated' ? undefined : state }
    });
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
    const { form, right, id, state } = await read(event);
    const person = form.get('person');
    const part = 'split' as const;
    const revoke = readCheckbox(form, 'revoke') === true;
    if (!isUuid(person)) return fail(400, { part, splitProblem: true, revoke });
    const reason = conclude(
      event,
      resultOf(
        event,
        await splitPerson(getDatabase(), right, { person, household: id }, state, revoke)
      )
    );
    // The page asks again, with what the host has chosen.
    return fail(409, { part, reason, person, revoke });
  }
};
