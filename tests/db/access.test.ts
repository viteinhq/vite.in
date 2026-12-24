import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { findEventLocale, findInvitation, type NewEvent } from '#lib/server/db/events.ts';
import {
  createEventWithHostLink,
  findHostedEvent,
  findHostLink,
  listResponses,
  revokeHostLink
} from '#lib/server/db/host-links.ts';
import { migrateDatabase } from '#lib/server/db/migrate.ts';
import {
  changeResponse,
  createResponse,
  findOwnResponse,
  findResponseLink
} from '#lib/server/db/responses.ts';
import { event, hostLink, response } from '#lib/server/db/schema.ts';
import { hashToken, newToken } from '#lib/server/token.ts';
import { newResponseInput } from '../response.ts';
import { POSTGRES_VERSIONS, usePostgres } from './postgres.ts';

// An assertion that fails prints its values. So none of them contains a token.

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(Date.now() + days * DAY);
const ada = newResponseInput({ note: 'I bring cake' });
const bob = newResponseInput({ guestName: 'Bob', status: 'no' });

describe.each(POSTGRES_VERSIONS)('secret links on Postgres %i', (version) => {
  const postgres = usePostgres(version);
  let pool: Pool;
  let db: NodePgDatabase;

  beforeAll(async () => {
    const url = await postgres.createDatabase();
    await migrateDatabase(url);
    pool = new Pool({ connectionString: url });
    db = drizzle({ client: pool });
  });

  afterAll(() => pool.end());

  const create = async (values: Partial<NewEvent> = {}, token = newToken()) => {
    const party: NewEvent = {
      title: 'Party',
      theme: 'plain',
      locale: 'de',
      startsAt: inDays(7),
      timezone: 'Europe/Zurich',
      hostName: 'Kim',
      status: 'published',
      ...values
    };
    const created = await createEventWithHostLink(db, party, token, 30);
    if (!created) throw new Error('The event was not created');
    return { ...created, token };
  };
  const change = (id: string, values: Partial<typeof event.$inferInsert>) =>
    db.update(event).set(values).where(eq(event.id, id));
  const respond = async (publicId: string, token = newToken()) => {
    const created = await createResponse(db, publicId, token, ada);
    if (typeof created !== 'object') throw new Error('The response was not created');
    return { id: created.id, token };
  };
  const responsesTo = (eventId: string) =>
    db.select().from(response).where(eq(response.eventId, eventId));

  describe('creating an event with its host link', () => {
    test('stores the token only as a hash', async () => {
      const { id, token } = await create();
      const links = await db.select().from(hostLink).where(eq(hostLink.eventId, id));
      expect(links).toHaveLength(1);
      expect(JSON.stringify(links).includes(token)).toBe(false);
      expect(links[0]?.tokenHash === hashToken(token)).toBe(true);
    });

    test('several times at once creates one event, and every call gets it', async () => {
      const token = newToken();
      const title = `Party ${randomUUID()}`;
      const events = await Promise.all(Array.from({ length: 8 }, () => create({ title }, token)));
      expect(new Set(events.map(({ id }) => id)).size).toBe(1);
      expect(await db.select().from(event).where(eq(event.title, title))).toHaveLength(1);
    });

    test('again with other values changes nothing', async () => {
      const { id, token } = await create();
      const again = await create({ title: 'Other' }, token);
      expect({ id: again.id, title: again.title }).toEqual({ id, title: 'Party' });
    });

    test('with a revoked token creates nothing and gives no access', async () => {
      const { id, token } = await create();
      await db.update(hostLink).set({ revokedAt: new Date() }).where(eq(hostLink.eventId, id));
      const title = `Party ${randomUUID()}`;
      await expect(create({ title }, token)).rejects.toThrow('The event was not created');
      expect(await db.select().from(event).where(eq(event.title, title))).toEqual([]);
    });
  });

  describe('a host link', () => {
    test('opens only its own event', async () => {
      const [a, b] = [await create(), await create()];
      expect((await findHostLink(db, a.token))?.publicId).toBe(a.publicId);
      expect((await findHostedEvent(db, a.publicId, a.token))?.id).toBe(a.id);
      expect(await findHostedEvent(db, b.publicId, a.token)).toBeUndefined();
      expect(await findHostLink(db, newToken())).toBeUndefined();
      expect(await findHostedEvent(db, '\0', a.token)).toBeUndefined();
    });

    test('also opens a draft', async () => {
      const { id, publicId, token } = await create({ status: 'draft' });
      expect((await findHostedEvent(db, publicId, token))?.id).toBe(id);
    });

    test('is not a link of a guest, and the other way round', async () => {
      const { publicId, token } = await create();
      const guest = await respond(publicId);
      expect(await findOwnResponse(db, publicId, token)).toBeUndefined();
      expect(await findResponseLink(db, token)).toBeUndefined();
      expect(await findHostedEvent(db, publicId, guest.token)).toBeUndefined();
      expect(await findHostLink(db, guest.token)).toBeUndefined();
    });

    test('ends with the event', async () => {
      const { id, publicId, token } = await create();
      await change(id, { deleteAfter: inDays(-1) });
      expect(await findHostLink(db, token)).toBeUndefined();
      expect(await findHostedEvent(db, publicId, token)).toBeUndefined();
    });

    test('lists the responses of this event only, without a hash', async () => {
      const [a, b] = [await create(), await create()];
      await respond(a.publicId);
      await createResponse(db, b.publicId, newToken(), bob);
      expect(await listResponses(db, a.id)).toEqual([{ ...ada, late: false }]);
    });
  });

  describe('revoking a host link', () => {
    const addLink = async (eventId: string) => {
      const token = newToken();
      const [link] = await db
        .insert(hostLink)
        .values({ eventId, tokenHash: hashToken(token) })
        .returning({ id: hostLink.id });
      if (!link) throw new Error('The link was not created');
      return { id: link.id, token };
    };
    const linksOf = (eventId: string) =>
      db.select().from(hostLink).where(eq(hostLink.eventId, eventId));

    test('takes effect at once, but the last one stays', async () => {
      const { id, publicId, token } = await create();
      const second = await addLink(id);
      expect(await revokeHostLink(db, id, second.id)).toBe('revoked');
      expect(await findHostedEvent(db, publicId, second.token)).toBeUndefined();
      expect(await findHostLink(db, second.token)).toBeUndefined();

      const last = (await linksOf(id)).find(({ revokedAt }) => !revokedAt);
      expect(await revokeHostLink(db, id, last?.id ?? '')).toBe('last');
      expect((await findHostedEvent(db, publicId, token))?.id).toBe(id);
      // Revoking a link again changes nothing.
      expect(await revokeHostLink(db, id, second.id)).toBe('revoked');
    });

    test('all of them at once leaves one', async () => {
      for (let round = 0; round < 10; round++) {
        const { id } = await create();
        await addLink(id);
        await addLink(id);
        const results = await Promise.all(
          (await linksOf(id)).map((link) => revokeHostLink(db, id, link.id))
        );
        expect(results.sort()).toEqual(['last', 'revoked', 'revoked']);
        expect((await linksOf(id)).filter(({ revokedAt }) => !revokedAt)).toHaveLength(1);
      }
    });

    test('of another event does nothing', async () => {
      const [a, b] = [await create(), await create()];
      const { id, token } = await addLink(b.id);
      expect(await revokeHostLink(db, a.id, id)).toBe('unknown');
      expect(await revokeHostLink(db, a.id, 'no id')).toBe('unknown');
      expect((await findHostLink(db, token))?.publicId).toBe(b.publicId);
    });
  });

  describe('a response', () => {
    test('several times at once is stored once, and every call gets it', async () => {
      const { id, publicId } = await create();
      const token = newToken();
      const results = await Promise.all(Array.from({ length: 8 }, () => respond(publicId, token)));
      expect(new Set(results.map((result) => result.id)).size).toBe(1);
      const stored = await responsesTo(id);
      expect(stored).toHaveLength(1);
      expect(JSON.stringify(stored).includes(token)).toBe(false);
    });

    test('with a used token does not overwrite the first one', async () => {
      const { publicId } = await create();
      const { token } = await respond(publicId);
      for (const other of [bob, { ...ada, note: null }, { ...ada, status: 'no' } as const]) {
        expect(await createResponse(db, publicId, token, other)).toBe('different');
      }
      expect(await createResponse(db, publicId, token, ada)).toMatchObject(ada);
      expect((await findOwnResponse(db, publicId, token))?.response).toMatchObject(ada);
    });

    test('with one token and two contents at once is stored once', async () => {
      for (let round = 0; round < 10; round++) {
        const { id, publicId } = await create();
        const token = newToken();
        const results = await Promise.all(
          [ada, bob].map((input) => createResponse(db, publicId, token, input))
        );
        expect(results.filter((result) => result === 'different')).toHaveLength(1);
        const stored = await responsesTo(id);
        expect(stored).toHaveLength(1);
        expect(results.find((result) => typeof result === 'object')).toMatchObject({
          id: stored[0]?.id,
          guestName: stored[0]?.guestName
        });
      }
    });

    test('that differs from the stored one is closed after the start', async () => {
      const { id, publicId } = await create();
      const { token } = await respond(publicId);
      await change(id, { startsAt: inDays(-1) });
      expect(await createResponse(db, publicId, token, bob)).toBe('closed');
      expect(await createResponse(db, publicId, token, ada)).toMatchObject(ada);
      expect(await listResponses(db, id)).toEqual([{ ...ada, late: false }]);
    });

    test('with a token from another event is not stored', async () => {
      const [a, b] = [await create(), await create()];
      const { token } = await respond(a.publicId);
      expect(await createResponse(db, b.publicId, token, bob)).toBeUndefined();
      expect(await responsesTo(b.id)).toEqual([]);
    });

    test('is possible for a published event before it starts', async () => {
      const started = await create();
      await change(started.id, { startsAt: inDays(-1) });
      const cancelled = await create({ status: 'cancelled' });
      for (const { id, publicId } of [started, cancelled]) {
        expect(await createResponse(db, publicId, newToken(), ada)).toBe('closed');
        expect(await responsesTo(id)).toEqual([]);
        expect((await findInvitation(db, publicId))?.open).toBe(false);
      }
    });

    test('knows neither drafts nor expired events', async () => {
      const draft = await create({ status: 'draft' });
      const expired = await create();
      const { token } = await respond(expired.publicId);
      await change(expired.id, { deleteAfter: inDays(-1) });
      expect(await findResponseLink(db, token)).toBeUndefined();
      expect(await findOwnResponse(db, expired.publicId, token)).toBeUndefined();
      for (const publicId of [draft.publicId, expired.publicId, 'unknown', '\0']) {
        expect(await createResponse(db, publicId, newToken(), ada)).toBeUndefined();
        expect(await findInvitation(db, publicId)).toBeUndefined();
        // The language would tell that the event exists.
        expect(await findEventLocale(db, publicId)).toBeUndefined();
      }
    });

    test('waits for a host who cancels at the same moment', async () => {
      const { id, publicId } = await create();
      const { id: responseId, token } = await respond(publicId);
      const results: Promise<unknown>[] = [];
      await db.transaction(async (tx) => {
        await tx.update(event).set({ status: 'cancelled' }).where(eq(event.id, id));
        results.push(
          createResponse(db, publicId, newToken(), bob),
          changeResponse(db, publicId, token, responseId, bob)
        );
        // Both have to arrive before the host is done.
        await expect
          .poll(async () => {
            const { rows } = await pool.query<{ waiting: number }>(
              "select count(*)::int as waiting from pg_stat_activity where wait_event_type = 'Lock'"
            );
            return rows[0]?.waiting;
          })
          .toBe(2);
      });
      expect(await Promise.all(results)).toEqual(['closed', 'closed']);
      expect(await listResponses(db, id)).toEqual([{ ...ada, late: false }]);
    });
  });

  describe('changing a response', () => {
    test('changes the own one only', async () => {
      const { id, publicId } = await create();
      const [first, second] = [await respond(publicId), await respond(publicId)];
      expect(await changeResponse(db, publicId, first.token, first.id, bob)).toBe('changed');
      // The token decides. The ID of another response gives no access to it.
      expect(await changeResponse(db, publicId, first.token, second.id, bob)).toBeUndefined();
      expect(await changeResponse(db, publicId, newToken(), second.id, bob)).toBeUndefined();
      expect((await findOwnResponse(db, publicId, second.token))?.response).toMatchObject(ada);
      expect(await listResponses(db, id)).toEqual(
        expect.arrayContaining([ada, bob].map((it) => ({ ...it, late: false })))
      );
    });

    test('needs the event it belongs to', async () => {
      const [a, b] = [await create(), await create()];
      const { id, token } = await respond(a.publicId);
      expect(await findOwnResponse(db, b.publicId, token)).toBeUndefined();
      expect(await changeResponse(db, b.publicId, token, id, bob)).toBeUndefined();
      expect((await findOwnResponse(db, a.publicId, token))?.response).toMatchObject(ada);
    });

    test('is not possible after the start, but the response stays readable', async () => {
      const { id, publicId } = await create();
      const own = await respond(publicId);
      await change(id, { startsAt: inDays(-1) });
      expect(await changeResponse(db, publicId, own.token, own.id, bob)).toBe('closed');
      expect(await findOwnResponse(db, publicId, own.token)).toMatchObject({
        response: ada,
        event: { open: false }
      });
      // Sent twice, and the event started in between.
      expect(await createResponse(db, publicId, own.token, ada)).toMatchObject({ id: own.id });
    });
  });
});
