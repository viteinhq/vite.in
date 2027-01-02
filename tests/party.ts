import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { answerField, type Question } from '#lib/question.ts';
import { responseFields } from '#lib/server/db/responses.ts';
import type { NewEvent } from '#lib/server/db/events.ts';
import { createEventWithHostLink } from '#lib/server/db/host-links.ts';
import { listQuestions } from '#lib/server/db/questions.ts';
import { event, question, response } from '#lib/server/db/schema.ts';
import { dateState, eventState } from '#lib/server/event-state.ts';
import { stateOf } from '#lib/server/response-state.ts';
import { hashToken, newToken } from '#lib/server/token.ts';
import { freePort, startApp, type Settings } from './app.ts';
import { usePostgres } from './db/postgres.ts';
import { request, submit } from './http.ts';

// The built app with a real Postgres, and forms that are sent without its pages. An assertion that
// fails prints its values. So none of them may contain a token.

export const ORIGIN = 'https://party.example';
export const DAY = 24 * 60 * 60 * 1000;
export const inDays = (days: number) => new Date(Date.now() + days * DAY);

export interface Party {
  id: string;
  publicId: string;
  address: string;
  token: string;
  cookie: string;
  questions: Question[];
}
export interface Guest {
  id: string;
  address: string;
  token: string;
  cookie: string;
  status: number | undefined;
  answer: Awaited<ReturnType<typeof request>>;
}
type Fields = Record<string, string>;

/**
 * Starts everything before the tests of a file or a group, and ends it afterwards. Node loads the
 * module `probe` before the app.
 */
export function useParty(
  version: Parameters<typeof usePostgres>[0],
  settings: () => Settings = () => ({}),
  probe?: URL
) {
  const postgres = usePostgres(version);
  let app: ReturnType<typeof startApp>;
  let port: number;
  let pool: Pool;
  let db: NodePgDatabase;

  beforeAll(async () => {
    port = await freePort();
    const url = await postgres.createDatabase();
    const { TZ } = process.env;
    try {
      // Nothing may depend on the time zone of the server.
      process.env.TZ = 'Pacific/Kiritimati';
      app = startApp({ ORIGIN, PORT: String(port), DATABASE_URL: url, ...settings() }, probe);
    } finally {
      if (TZ === undefined) delete process.env.TZ;
      else process.env.TZ = TZ;
    }
    await app.listening;
    pool = new Pool({ connectionString: url });
    db = drizzle({ client: pool });
  }, 180_000);

  afterAll(async () => {
    await pool.end();
    await app.stop();
  });

  const get = (path: string, cookie = '', language = 'en') =>
    request(port, {
      path,
      headers: { 'accept-language': language, ...(cookie && { cookie }) }
    });
  const post = (path: string, fields: Fields, cookie = '', origin = ORIGIN) =>
    submit(port, path, fields, {
      ...{ origin, accept: 'text/html', 'accept-language': 'en' },
      ...(cookie && { cookie })
    });

  /** For a form with several fields of the same name. */
  const postBody = (path: string, body: string, cookie = '', origin = ORIGIN) =>
    request(port, {
      ...{ method: 'POST', path, body },
      headers: {
        ...{ 'content-type': 'application/x-www-form-urlencoded', origin, accept: 'text/html' },
        ...{ 'accept-language': 'en', ...(cookie && { cookie }) }
      }
    });

  /** The same as the scripts of a page do it. The answer is the result, without the page. */
  const postAsScript = (path: string, fields: Fields, cookie: string) =>
    submit(port, path, fields, {
      ...{ origin: ORIGIN, accept: 'application/json', 'x-sveltekit-action': 'true' },
      ...{ 'accept-language': 'en', cookie }
    });

  /** Creates a published event with its questions. */
  const invite = async (
    values: Partial<NewEvent> = {},
    questions: Partial<Omit<Question, 'id'>>[] = []
  ): Promise<Party> => {
    const token = newToken();
    const created = await createEventWithHostLink(
      db,
      {
        ...{ title: 'Party', theme: 'plakat', locale: 'en-GB', hostName: 'Kim' },
        ...{ startsAt: inDays(20), timezone: 'Europe/Zurich', maxCompanions: 3 },
        ...{ status: 'published', ...values }
      },
      token,
      30
    );
    if (!created) throw new Error('The event was not created');
    const { id, publicId } = created;
    if (questions.length > 0) {
      await db.insert(question).values(
        questions.map((values, index) => ({
          ...{ eventId: id, label: `Question ${index + 1}`, type: 'text' as const },
          ...{ position: index + 1, ...values }
        }))
      );
    }
    return {
      ...{ id, publicId, address: `/e/${publicId}`, token, cookie: `host_token=${token}` },
      questions: await listQuestions(db, id)
    };
  };

  const readEvent = async ({ id }: { id: string }) => {
    const [found] = await db.select().from(event).where(eq(event.id, id));
    if (!found) throw new Error('The event is missing');
    return found;
  };
  /** The hidden fields of a form that somebody opens now. */
  const statesOf = async (address: string): Promise<Fields> => {
    const publicId = address.slice('/e/'.length);
    const [found] = await db.select().from(event).where(eq(event.publicId, publicId));
    return found ? { date_state: dateState(found), event_state: eventState(found) } : {};
  };
  const dateOf = async (address: string): Promise<Fields> => {
    const { date_state } = await statesOf(address);
    return date_state ? { date_state } : {};
  };

  /** Sends the form of a new guest. */
  const respond = async (
    address: string,
    fields: Fields = {},
    token = newToken()
  ): Promise<Guest> => {
    const answer = await post(address, {
      ...{ token, name: 'Mia', status: 'yes', ...(await dateOf(address)), ...fields }
    });
    const [found] = await db
      .select({ id: response.id })
      .from(response)
      .where(eq(response.editTokenHash, hashToken(token)));
    return {
      ...{ answer, status: answer.status, address, token, id: found?.id ?? randomUUID() },
      cookie: `response_token=${token}`
    };
  };
  /** Sends the form for a response that exists. */
  const change = async (guest: Guest, fields: Fields = {}) =>
    post(
      `${guest.address}/reply`,
      { id: guest.id, name: 'Mia', status: 'yes', ...(await dateOf(guest.address)), ...fields },
      guest.cookie
    );
  /** Sends the form of a host for somebody who has responded in person. */
  const enter = async (
    party: Party,
    fields: Fields = {},
    { key = randomUUID(), cookie = party.cookie }: { key?: string; cookie?: string } = {}
  ) =>
    post(
      `${party.address}/host/guests/new`,
      {
        ...{ key, name: 'Rosa', status: 'yes', age: 'adult' },
        ...{ ...(await dateOf(party.address)), ...fields }
      },
      cookie
    );
  /** Sends the form of a host for a response, by default as opened a moment ago. */
  const correct = async (
    party: Party,
    guest: { id: string },
    fields: Fields = {},
    { state, cookie = party.cookie }: { state?: string; cookie?: string } = {}
  ) => {
    const now = await read(guest);
    return post(
      `${party.address}/host/guests/change?id=${guest.id}`,
      {
        ...{ state: state ?? (now ? stateOf(now) : 'x'), status: 'yes' },
        ...{ ...(await dateOf(party.address)), ...fields }
      },
      cookie
    );
  };
  /** Sends the form with which a guest confirms the date. */
  const confirm = async (guest: Guest, fields: Fields = {}, cookie = guest.cookie) =>
    post(
      `${guest.address}/reply/confirm`,
      { id: guest.id, ...(await dateOf(guest.address)), ...fields },
      cookie
    );
  /** The same for a host who has heard it from the guest. */
  const vouch = async (
    party: Party,
    { id }: { id: string },
    fields: Fields = {},
    cookie = party.cookie
  ) =>
    post(
      `${party.address}/host/guests/confirm?id=${id}`,
      { ...(await dateOf(party.address)), ...fields },
      cookie
    );
  const takeOut = (party: Party, { id }: { id: string }, cookie = party.cookie) =>
    post(`${party.address}/host/guests/remove?id=${id}`, {}, cookie);
  /** What the database contains about a guest. */
  const read = async ({ id }: { id: string }) => {
    const [found] = await db
      .select({ ...responseFields, guestStatusAt: response.guestStatusAt })
      .from(response)
      .where(eq(response.id, id));
    return found;
  };
  /** Fills an event with 500 responses, each with everything as long as possible. */
  const crowd = async ({ id }: { id: string }) => {
    await pool.query(
      `with added as (
         insert into response (event_id, guest_name, status, note, edit_token_hash)
         select $1::uuid, repeat('🎉', 80), 'yes', repeat('🎉', 500), $1::text || '-' || n
         from generate_series(1, 500) n returning id
       ), companions as (
         insert into companion (response_id, is_child, name)
         select id, n > 5, repeat('🎉', 80) from added, generate_series(1, 10) n
       )
       insert into answer (event_id, response_id, question_id, value)
       select $1::uuid, added.id, question.id, repeat('🎉', 500) from added, question
       where question.event_id = $1::uuid`,
      [id]
    );
  };
  /** Changes an event past the app, for example to let time pass. */
  const set = async (party: { id: string }, values: Partial<typeof event.$inferInsert>) => {
    if (Object.keys(values).length === 0) return;
    await db.update(event).set(values).where(eq(event.id, party.id));
  };

  return {
    ...{
      get,
      post,
      postBody,
      postAsScript,
      invite,
      respond,
      change,
      enter,
      correct,
      confirm,
      vouch,
      takeOut
    },
    ...{ statesOf, crowd, read, readEvent, set },
    questionsOf: ({ id }: { id: string }) => listQuestions(db, id),
    query: async <Row extends object>(text: string, values: unknown[] = []) =>
      (await pool.query<Row>(text, values)).rows,
    connect: () => pool.connect(),
    output: () => app.output(),
    /** Ends the app before the tests are over. */
    stop: () => app.stop(),
    pid: () => app.pid,
    port: () => port
  };
}

/** The fields for answers, in the order of the questions. */
export const answersTo = (questions: Question[], ...values: string[]): Fields =>
  Object.fromEntries(
    values.map((value, index) => [answerField(questions[index]?.id ?? ''), value])
  );
