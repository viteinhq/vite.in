import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { countPeople } from '#lib/response.ts';
import { findInvitation, MAX_RESPONSES, type NewEvent } from '#lib/server/db/events.ts';
import {
  createEventWithHostLink,
  deleteHostedEvent,
  findHostedEvent,
  listResponses
} from '#lib/server/db/host-links.ts';
import { migrateDatabase } from '#lib/server/db/migrate.ts';
import {
  changeResponse,
  countResponses,
  createResponse,
  findOwnResponse
} from '#lib/server/db/responses.ts';
import { companion, event, hostLink } from '#lib/server/db/schema.ts';
import { hashToken, newToken } from '#lib/server/token.ts';
import { newResponseInput } from '../response.ts';
import { POSTGRES_VERSIONS, usePostgres } from './postgres.ts';

const DAY = 24 * 60 * 60 * 1000;

describe.each(POSTGRES_VERSIONS)('who comes to an event on Postgres %i', (version) => {
  const postgres = usePostgres(version);
  let pool: Pool;
  let db: NodePgDatabase;

  beforeAll(async () => {
    const url = await postgres.createDatabase();
    await migrateDatabase(url);
    pool = new Pool({ connectionString: url, max: 20 });
    db = drizzle({ client: pool });
  });

  afterAll(() => pool.end());

  const create = async (values: Partial<NewEvent> = {}) => {
    const token = newToken();
    const created = await createEventWithHostLink(
      db,
      {
        title: 'Party',
        theme: 'plain',
        locale: 'de',
        startsAt: new Date(Date.now() + 7 * DAY),
        timezone: 'Europe/Zurich',
        hostName: 'Kim',
        status: 'published',
        maxCompanions: 3,
        ...values
      },
      token,
      30
    );
    if (!created) throw new Error('The event was not created');
    return { ...created, token };
  };
  const totals = async (eventId: string) => countPeople(await listResponses(db, eventId));
  const none = { adults: 0, children: 0 };

  describe('companions', () => {
    test('are stored and counted, and a change to "no" deletes them', async () => {
      const { id, publicId } = await create();
      const token = newToken();
      const coming = newResponseInput({ companionAdults: 1, companionChildren: 2 });
      const created = await createResponse(db, publicId, token, coming);
      if (typeof created !== 'object') throw new Error('The response was not created');
      expect((await findOwnResponse(db, publicId, token))?.response).toMatchObject(coming);
      expect(await totals(id)).toEqual({ yes: { adults: 2, children: 2 }, maybe: none, no: 0 });

      const maybe = { ...coming, status: 'maybe', isChild: true, companionAdults: 0 } as const;
      expect(await changeResponse(db, publicId, token, created.id, maybe)).toBe('changed');
      expect(await totals(id)).toEqual({ yes: none, maybe: { adults: 0, children: 3 }, no: 0 });

      const no = newResponseInput({ status: 'no' });
      expect(await changeResponse(db, publicId, token, created.id, no)).toBe('changed');
      expect(await totals(id)).toEqual({ yes: none, maybe: none, no: 1 });
      const left = await db.select().from(companion).where(eq(companion.responseId, created.id));
      expect(left).toEqual([]);
    });

    test('above the number of the host are neither stored nor changed', async () => {
      const { id, publicId } = await create({ maxCompanions: 2 });
      const crowded = newResponseInput({ companionAdults: 2, companionChildren: 1 });
      const token = newToken();
      expect(await createResponse(db, publicId, token, crowded)).toBe('crowded');
      const allowed = { ...crowded, companionChildren: 0 };
      const created = await createResponse(db, publicId, token, allowed);
      if (typeof created !== 'object') throw new Error('The response was not created');
      expect(await changeResponse(db, publicId, token, created.id, crowded)).toBe('crowded');
      expect(await listResponses(db, id)).toEqual([{ ...allowed, late: false }]);
    });

    test('are part of the comparison when a form arrives again', async () => {
      const { publicId } = await create();
      const token = newToken();
      const first = newResponseInput({ companionAdults: 1 });
      await createResponse(db, publicId, token, first);
      expect(await createResponse(db, publicId, token, first)).toMatchObject(first);
      for (const other of [
        { isChild: true },
        { companionAdults: 0 },
        { companionAdults: 0, companionChildren: 1 },
        { companionChildren: 1 }
      ]) {
        const again = await createResponse(db, publicId, token, { ...first, ...other });
        expect(again).toBe('different');
      }
      expect((await findOwnResponse(db, publicId, token))?.response).toMatchObject(first);
    });

    test('of two changes at the same moment are never mixed', async () => {
      const { id, publicId } = await create();
      const token = newToken();
      const created = await createResponse(db, publicId, token, newResponseInput());
      if (typeof created !== 'object') throw new Error('The response was not created');
      const inputs = [
        newResponseInput({ guestName: 'Three', companionAdults: 3 }),
        newResponseInput({ guestName: 'Two', companionChildren: 2 }),
        newResponseInput({ guestName: 'None', status: 'no' })
      ];
      for (let round = 0; round < 10; round++) {
        await Promise.all(
          inputs.map((input) => changeResponse(db, publicId, token, created.id, input))
        );
        const [stored] = await listResponses(db, id);
        const last = inputs.find(({ guestName }) => guestName === stored?.guestName);
        expect(stored).toEqual({ ...last, late: false });
      }
    });
  });

  describe('the maximum of responses', () => {
    /** Adds responses without the checks of the app. */
    const fill = (eventId: string, count: number) =>
      pool.query(
        `insert into response (event_id, guest_name, status, edit_token_hash)
         select $1, 'Guest', 'yes', gen_random_uuid() from generate_series(1, $2::int)`,
        [eventId, count]
      );

    test('holds when many guests respond at the same moment', async () => {
      expect(MAX_RESPONSES).toBe(500);
      const { id, publicId } = await create();
      await fill(id, MAX_RESPONSES - 3);
      // Opens all connections first, so that the guests really arrive together.
      await Promise.all(Array.from({ length: 20 }, () => pool.query('select pg_sleep(0.1)')));
      const results = await Promise.all(
        Array.from({ length: 20 }, () =>
          createResponse(db, publicId, newToken(), newResponseInput())
        )
      );
      expect(results.filter((result) => typeof result === 'object')).toHaveLength(3);
      expect(results.filter((result) => result === 'full')).toHaveLength(17);
      expect(await countResponses(db, id)).toBe(MAX_RESPONSES);
      expect(await findInvitation(db, publicId)).toMatchObject({ open: true, full: true });
    });

    test('leaves stored responses reachable and other events open', async () => {
      const { id, publicId } = await create();
      const token = newToken();
      const first = newResponseInput({ companionAdults: 1 });
      const created = await createResponse(db, publicId, token, first);
      if (typeof created !== 'object') throw new Error('The response was not created');
      await fill(id, MAX_RESPONSES - 1);
      // Sent twice, and the event has become full in between.
      expect(await createResponse(db, publicId, token, first)).toMatchObject({ id: created.id });
      const other = { ...first, guestName: 'Bob' };
      expect(await createResponse(db, publicId, token, other)).toBe('full');
      expect(await changeResponse(db, publicId, token, created.id, other)).toBe('changed');
      expect(await countResponses(db, id)).toBe(MAX_RESPONSES);

      const next = await create();
      expect(await createResponse(db, next.publicId, newToken(), first)).toMatchObject(first);
      expect((await findInvitation(db, next.publicId))?.full).toBe(false);
    });

    test('blocks no other event while somebody responds', async () => {
      const [busy, other] = [await create(), await create()];
      await db.transaction(async (tx) => {
        await tx.select().from(event).where(eq(event.id, busy.id)).for('no key update');
        const input = newResponseInput();
        expect(await createResponse(db, other.publicId, newToken(), input)).toMatchObject(input);
        // Reading never waits.
        expect((await findInvitation(db, busy.publicId))?.open).toBe(true);
      });
    });
  });

  describe('deleting an event', () => {
    test('needs its own valid host link, and leaves nothing behind', async () => {
      const [a, b] = [await create(), await create()];
      const input = newResponseInput({ companionAdults: 1 });
      const guest = newToken();
      await createResponse(db, a.publicId, guest, input);
      await createResponse(db, b.publicId, newToken(), input);
      expect(await deleteHostedEvent(db, a.publicId, b.token)).toBe(false);
      expect(await deleteHostedEvent(db, a.publicId, guest)).toBe(false);
      expect(await deleteHostedEvent(db, a.publicId, newToken())).toBe(false);
      expect(await deleteHostedEvent(db, '\0', a.token)).toBe(false);
      expect(await countResponses(db, a.id)).toBe(1);

      expect(await deleteHostedEvent(db, a.publicId, a.token)).toBe(true);
      expect(await deleteHostedEvent(db, a.publicId, a.token)).toBe(false);
      expect(await findHostedEvent(db, a.publicId, a.token)).toBeUndefined();
      expect(await countResponses(db, a.id)).toBe(0);
      const links = await db.select().from(hostLink).where(eq(hostLink.eventId, a.id));
      expect(links).toEqual([]);
      // The other event still has everything.
      expect(await listResponses(db, b.id)).toEqual([{ ...input, late: false }]);
    });

    test('does not work with a revoked link or after the end', async () => {
      const revoked = await create();
      await db
        .update(hostLink)
        .set({ revokedAt: new Date() })
        .where(eq(hostLink.tokenHash, hashToken(revoked.token)));
      expect(await deleteHostedEvent(db, revoked.publicId, revoked.token)).toBe(false);
      const ended = await create();
      await db
        .update(event)
        .set({ deleteAfter: new Date(Date.now() - DAY) })
        .where(eq(event.id, ended.id));
      expect(await deleteHostedEvent(db, ended.publicId, ended.token)).toBe(false);
    });

    test('twice at once succeeds once', async () => {
      const { publicId, token } = await create();
      const results = await Promise.all(
        Array.from({ length: 4 }, () => deleteHostedEvent(db, publicId, token))
      );
      expect(results.filter(Boolean)).toHaveLength(1);
    });
  });
});
