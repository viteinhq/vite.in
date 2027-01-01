import { randomUUID } from 'node:crypto';
import { stateOfPeople } from '#lib/server/expected-state.ts';
import type { StoredPerson } from '#lib/expected.ts';
import type { Party, useParty } from './party.ts';

// The forms for the list of expected guests, sent without their pages.

interface Options {
  cookie?: string;
  key?: string;
  /** What the form was opened for. By default, what is stored now. */
  state?: string;
}
type Fields = Record<string, string>;

export interface StoredHousehold {
  id: string;
  people: StoredPerson[];
}

export function expectedOf(app: ReturnType<typeof useParty>) {
  const base = (party: Party) => `${party.address}/host/expected`;

  /** The households as they are stored, in their order. */
  const households = async ({ id }: { id: string }): Promise<StoredHousehold[]> => {
    const rows = await app.query<StoredPerson & { household: string }>(
      `select household.id as household, invitee.id, name, is_child as "isChild"
       from household join invitee on household_id = household.id
       where event_id = $1 order by household.position, invitee.position`,
      [id]
    );
    const all = new Map<string, StoredPerson[]>();
    for (const { household, ...person } of rows) {
      all.set(household, [...(all.get(household) ?? []), person]);
    }
    return [...all].map(([id, people]) => ({ id, people }));
  };
  /** The same as texts, such as `Tom + Mia*`. A star marks a child. */
  const list = async (party: { id: string }) =>
    (await households(party)).map(({ people }) =>
      people.map(({ name, isChild }) => name + (isChild ? '*' : '')).join(' + ')
    );
  const person = async (party: { id: string }, name: string) => {
    const household = (await households(party)).find(({ people }) =>
      people.some((it) => it.name === name)
    );
    const found = household?.people.find((it) => it.name === name);
    if (!household || !found) throw new Error('Nobody on the list has this name');
    return { ...found, household, state: stateOfPeople(household.people) };
  };

  const paste = (
    party: Party,
    text: string,
    { key = randomUUID(), cookie = party.cookie }: Options = {},
    action: 'preview' | 'edit' | 'save' = 'save'
  ) => app.post(`${base(party)}/add?/${action}`, { key, list: text }, cookie);

  /** Creates an event with a list. */
  const inviteWith = async (text: string, values: Parameters<typeof app.invite>[0] = {}) => {
    const party = await app.invite(values);
    const { status } = await paste(party, text);
    if (status !== 303) throw new Error(`The list was not added: ${status}`);
    return party;
  };

  /** One of the forms of a household. */
  const edit = (
    party: Party,
    id: string,
    action: 'people' | 'add' | 'merge' | 'split',
    fields: Fields,
    cookie = party.cookie
  ) => app.post(`${base(party)}/household?/${action}&id=${id}`, fields, cookie);

  /** The form with all names of a household, as it is when somebody opens it now. */
  const peopleFields = (people: StoredPerson[]): Fields => ({
    state: stateOfPeople(people),
    ...Object.fromEntries(
      people.flatMap(({ id, name, isChild }) => [
        [`name_${id}`, name],
        [`age_${id}`, isChild ? 'child' : 'adult']
      ])
    )
  });

  const remove = async (
    party: Party,
    target: string,
    state: string,
    { cookie = party.cookie }: Options = {}
  ) => app.post(`${base(party)}/remove?${target}`, { state }, cookie);

  const download = (party: Party, language = 'en', cookie = party.cookie) =>
    app.get(`${base(party)}/export`, cookie, language);

  return {
    ...{ base, households, list, person, paste, inviteWith },
    ...{ edit, peopleFields, remove, download }
  };
}
