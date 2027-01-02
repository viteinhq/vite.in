import { stateOfPeople } from '#lib/server/expected-state.ts';
import { hashToken, newToken } from '#lib/server/token.ts';
import { assignmentsOf } from './assignments.ts';
import type { Party, useParty } from './party.ts';

// Personal links and the forms of households, sent without their pages. An assertion that fails
// prints its values, so none of them may contain a token.

/** A personal link as somebody of the household has it. */
export interface Link {
  token: string;
  /** What the browser sends once it has opened the link. */
  cookie: string;
  /** The address of the event. */
  address: string;
}
type Fields = Record<string, string>;

export interface StoredResponse {
  id: string;
  name: string;
  status: string;
  note: string | null;
  companions: number;
  householdId: string | null;
  viaHouseholdId: string | null;
  inviteeId: string | null;
}

export function personalOf(app: ReturnType<typeof useParty>) {
  const assignments = assignmentsOf(app);
  const { expected } = assignments;
  const base = (party: Party) => `${party.address}/host/personal`;
  const linkOf = (party: { address: string }, token: string): Link => ({
    ...{ token, cookie: `personal_token=${token}`, address: party.address }
  });
  const idOf = async (party: Party, name: string) =>
    (await expected.person(party, name)).household.id;

  /** Sends the form that creates a link for the household with somebody of this name. */
  const send = async (
    party: Party,
    name: string,
    {
      token = newToken(),
      cookie = party.cookie,
      query = '',
      state
    }: { token?: string; cookie?: string; query?: string; state?: string } = {}
  ) => {
    const { household } = await expected.person(party, name);
    return app.post(
      `${base(party)}/household?/create&id=${household.id}${query}`,
      { token, state: state ?? stateOfPeople(household.people) },
      cookie
    );
  };
  const create = async (party: Party, name: string): Promise<Link> => {
    const token = newToken();
    const { status } = await send(party, name, { token });
    if (status !== 200) throw new Error(`The link was not created: ${status}`);
    return linkOf(party, token);
  };
  /** A link that the app would not create in this state of the event. */
  const put = async (party: Party, name: string): Promise<Link> => {
    const token = newToken();
    await app.query(
      'insert into guest_link (event_id, household_id, token_hash) values ($1, $2, $3)',
      [party.id, await idOf(party, name), hashToken(token)]
    );
    return linkOf(party, token);
  };
  const revoke = async (party: Party, name: string, cookie = party.cookie) =>
    app.post(`${base(party)}/household?/revoke&id=${await idOf(party, name)}`, {}, cookie);
  const revokeAll = (party: Party, cookie = party.cookie) =>
    app.post(`${base(party)}?/revoke`, {}, cookie);
  const restrict = (party: Party, cookie = party.cookie) =>
    app.post(`${base(party)}?/restrict`, {}, cookie);
  const reopen = (party: Party, cookie = party.cookie) =>
    app.post(`${base(party)}?/reopen`, {}, cookie);

  const dateOf = async (address: string): Promise<Fields> => {
    const { date_state } = await app.statesOf(address);
    return date_state ? { date_state } : {};
  };
  /** The body of a form in which some people are ticked. */
  const bodyOf = (fields: Fields, people: string[]) => {
    const body = new URLSearchParams(fields);
    for (const id of people) body.append('person', id);
    return body.toString();
  };
  /** The people of a household, by their names. `state` is what its form has shown. */
  const peopleOf = async (party: Party, names: string[], of = names[0] ?? '') => {
    const { household } = await expected.person(party, of);
    return {
      ids: names.map((name) => household.people.find((it) => it.name === name)?.id ?? name),
      people_state: stateOfPeople(household.people)
    };
  };

  /** Sends the first response of a household, in which these people come. */
  const respond = async (
    party: Party,
    link: Link,
    names: string[],
    fields: Fields = {},
    { of, token = newToken() }: { of?: string; token?: string } = {}
  ) => {
    const { ids, people_state } = await peopleOf(party, names, of);
    const answer = await app.postBody(
      `${party.address}/personal`,
      bodyOf(
        { token, status: 'yes', people_state, ...(await dateOf(party.address)), ...fields },
        ids
      ),
      link.cookie
    );
    const found = await responses(party);
    return {
      ...{ answer, status: answer.status, token, address: party.address },
      cookie: `response_token=${token}`,
      id: found.find(({ hash }) => hash === hashToken(token))?.id ?? ''
    };
  };
  /** Changes the response of a household. By default, the form knows what is stored now. */
  const change = async (
    party: Party,
    link: Link,
    id: string,
    names: string[],
    fields: Fields = {},
    of?: string
  ) => {
    const { ids, people_state } = await peopleOf(party, names, of);
    return app.postBody(
      `${party.address}/personal/reply`,
      bodyOf({ id, status: 'yes', people_state, ...(await dateOf(party.address)), ...fields }, ids),
      link.cookie
    );
  };
  const confirm = async (party: Party, link: { cookie: string }, id: string) =>
    app.post(
      `${party.address}/personal/reply/confirm`,
      { id, ...(await dateOf(party.address)) },
      link.cookie
    );
  const withdraw = (party: Party, link: { cookie: string }, id: string) =>
    app.post(`${party.address}/personal/reply/delete`, { id }, link.cookie);

  /** All responses of an event, the oldest one first. */
  const responses = ({ id }: { id: string }) =>
    app.query<StoredResponse & { hash: string | null }>(
      `select response.id, guest_name as name, status, note, edit_token_hash as hash,
         household_id as "householdId", via_household_id as "viaHouseholdId",
         invitee_id as "inviteeId",
         (select count(*)::int from companion where response_id = response.id) as companions
       from response where event_id = $1 order by created_at, id`,
      [id]
    );
  /** The names of everybody in a response, the guest first. */
  const namesIn = async (id: string) => {
    const rows = await app.query<{ name: string | null }>(
      `select name from (
         select guest_name as name, 0 as place from response where id = $1
         union all select name, 1 from companion where response_id = $1) as members
       order by place, name collate "C"`,
      [id]
    );
    return rows.map(({ name }) => name ?? '?').join(' ');
  };
  const validLinks = async ({ id }: { id: string }) =>
    (
      await app.query(
        'select 1 from guest_link where event_id = $1 and household_id is not null and revoked_at is null',
        [id]
      )
    ).length;
  const open = (link: Link, page = '', language = 'en') =>
    app.get(`${link.address}/personal${page}`, link.cookie, language);
  /** Whether a link still leads to its invitation, without and with the cookie. */
  const isValid = async (link: Link) => {
    const [first, later] = [await app.get(`/p/${link.token}`), await open(link)];
    const both = [first.status === 303, later.status === 200];
    if (both[0] !== both[1]) throw new Error('The link and its cookie disagree');
    return both[0];
  };

  return {
    ...{ base, linkOf, idOf, send, create, put, revoke, revokeAll, restrict, reopen },
    ...{ respond, change, confirm, withdraw, responses, namesIn, validLinks, open, isValid },
    ...{ assignments, expected }
  };
}
