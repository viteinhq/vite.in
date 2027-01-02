import type { Decision } from '#lib/server/db/assignments.ts';
import { stateOfPeople } from '#lib/server/expected-state.ts';
import { expectedOf } from './expected.ts';
import type { Guest, Party, useParty } from './party.ts';

// The forms that assign responses to households, sent without their pages.

interface Options {
  cookie?: string;
  /** What the form was opened for. By default, what is stored now. */
  seen?: Decision;
  /** The rest of the address, such as the page of the list. */
  place?: string;
}

export function assignmentsOf(app: ReturnType<typeof useParty>) {
  const expected = expectedOf(app);
  const base = (party: Party) => `${party.address}/host/guests`;

  /** What the host has said about a response. Undefined when the response is gone. */
  const decision = async ({ id }: { id: string }): Promise<Decision | undefined> => {
    const [row] = await app.query<{ household_id: string | null; not_on_list: boolean }>(
      'select household_id, not_on_list from response where id = $1',
      [id]
    );
    return row && (row.not_on_list ? 'none' : (row.household_id ?? ''));
  };
  /** The same as a name from the list, which is easier to read. */
  const nameOf = async (party: Party, guest: { id: string }) => {
    const stored = await decision(guest);
    const household = (await expected.households(party)).find(({ id }) => id === stored);
    return household ? household.people.map(({ name }) => name).join(' + ') : stored;
  };
  /** The household with somebody of this name, as a form names it. */
  const valueFor = async (party: Party, name: string) => {
    const { household } = await expected.person(party, name);
    return `${household.id}.${stateOfPeople(household.people)}`;
  };

  const send = async (
    party: Party,
    guest: { id: string },
    action: 'assign' | 'nobody' | 'undo',
    fields: Record<string, string>,
    { cookie = party.cookie, seen, place = '' }: Options = {}
  ) =>
    app.post(
      `${base(party)}/assign?/${action}&id=${guest.id}${place}`,
      { seen: seen ?? (await decision(guest)) ?? '', ...fields },
      cookie
    );
  /** Assigns a response to the household with somebody of this name. */
  const assign = async (party: Party, guest: { id: string }, name: string, options?: Options) =>
    send(party, guest, 'assign', { household: await valueFor(party, name) }, options);
  const nobody = (party: Party, guest: { id: string }, options?: Options) =>
    send(party, guest, 'nobody', {}, options);
  const undo = (party: Party, guest: { id: string }, options?: Options) =>
    send(party, guest, 'undo', {}, options);

  /** The field of the page with everything that is certain. */
  const certain = async (party: Party) => {
    const { body } = await app.get(`${base(party)}/certain`, party.cookie);
    return /name="pairs" value="([^"]*)"/.exec(body)?.[1] ?? '';
  };
  const confirm = async (party: Party, pairs?: string, cookie = party.cookie) =>
    app.post(`${base(party)}/certain`, { pairs: pairs ?? (await certain(party)) }, cookie);

  /** Creates an event with a list and a response for each name. */
  const gather = async (list: string, ...names: string[]) => {
    const party = await expected.inviteWith(list);
    const guests: Guest[] = [];
    for (const name of names) guests.push(await app.respond(party.address, { name }));
    return { party, guests };
  };

  return {
    ...{ base, decision, nameOf, valueFor, send, assign, nobody, undo },
    ...{ certain, confirm, gather, expected }
  };
}
