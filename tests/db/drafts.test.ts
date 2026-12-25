import { eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import type { NewEvent } from '#lib/server/db/events.ts';
import {
  changeHostedEvent,
  createEventWithHostLink,
  findHostedEvent,
  listResponses,
  publishEvent
} from '#lib/server/db/host-links.ts';
import { migrateDatabase } from '#lib/server/db/migrate.ts';
import { createResponse } from '#lib/server/db/responses.ts';
import { event, hostLink } from '#lib/server/db/schema.ts';
import { hashToken, newToken } from '#lib/server/token.ts';
import { newResponseInput } from '../response.ts';
import { POSTGRES_VERSIONS, usePostgres } from './postgres.ts';

// An assertion that fails prints its values. So none of them contains a token.

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(Date.now() + days * DAY);

describe.each(POSTGRES_VERSIONS)('drafts and their hosts on Postgres %i', (version) => {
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
  afterEach(() => void vi.restoreAllMocks());

  const input = (values: Partial<NewEvent> = {}) => ({
    title: 'Party',
    description: null,
    locale: 'de-CH',
    startsAt: inDays(7),
    endsAt: null,
    timezone: 'Europe/Zurich',
    locationName: null,
    address: null,
    maxCompanions: 3,
    hostName: 'Kim',
    ...values
  });
  const send = (token: string, values: Partial<NewEvent> = {}, retentionDays = 30) =>
    createEventWithHostLink(
      db,
      { ...input(values), theme: 'plakat', status: 'draft', ...values },
      token,
      retentionDays
    );
  const create = async (values: Partial<NewEvent> = {}) => {
    const token = newToken();
    const created = await send(token, values);
    if (!created) throw new Error('The event was not created');
    return { ...created, token };
  };
  const read = async (id: string) => {
    const [found] = await db.select().from(event).where(eq(event.id, id));
    if (!found) throw new Error('The event is missing');
    return found;
  };
  /** Moves the end of an event as if time had passed. */
  const age = (id: string, days: number) =>
    db
      .update(event)
      .set({ deleteAfter: sql`${event.deleteAfter} - make_interval(days => ${days}::int)` })
      .where(eq(event.id, id));
  const daysLeft = ({ deleteAfter }: { deleteAfter: Date }) =>
    (deleteAfter.getTime() - Date.now()) / DAY;
  const isWaiting = () =>
    expect
      .poll(async () => {
        const { rows } = await pool.query<{ waiting: number }>(
          `select count(*)::int as waiting from pg_stat_activity
           where wait_event_type = 'Lock' and datname = current_database()`
        );
        return rows[0]?.waiting;
      })
      .toBe(1);

  describe('the first form that arrives again', () => {
    test('changes the draft with everything it contains, and gives it 14 more days', async () => {
      const { id, publicId, token } = await create({ endsAt: inDays(8), address: 'Old street 1' });
      await age(id, 5);
      const values = {
        ...{ title: 'Garden party', hostName: 'Lena', description: 'Cake\nand tea' },
        ...{ startsAt: inDays(9), locationName: 'Garden', locale: 'en-GB', maxCompanions: 1 }
      };
      expect(await send(token, values)).toMatchObject({ id, publicId, status: 'draft' });
      const stored = await read(id);
      expect(stored).toMatchObject({ ...values, endsAt: null, address: null, status: 'draft' });
      expect(daysLeft(stored)).toBeCloseTo(14, 1);
      expect(await db.$count(hostLink, eq(hostLink.eventId, id))).toBe(1);
    });

    test.each(['published', 'cancelled'] as const)(
      'changes nothing of a %s event',
      async (status) => {
        const { id, token } = await create({ status });
        const before = await read(id);
        const again = await send(token, { title: 'Other', startsAt: inDays(20) });
        expect(again).toMatchObject({ id, status, title: 'Party' });
        expect(await read(id)).toEqual(before);
      }
    );

    test('never publishes a draft, whatever it asks for', async () => {
      const { id, token } = await create();
      await send(token, { status: 'published' });
      expect((await read(id)).status).toBe('draft');
    });

    test('has no effect with a link that is revoked or has ended', async () => {
      const [revoked, ended] = [await create(), await create()];
      await db
        .update(hostLink)
        .set({ revokedAt: new Date() })
        .where(eq(hostLink.eventId, revoked.id));
      await age(ended.id, 15);
      for (const { id, token } of [revoked, ended]) {
        expect(await send(token, { title: 'Other' })).toBeUndefined();
        expect((await read(id)).title).toBe('Party');
      }
    });

    test('waits for a host who publishes, and then changes nothing', async () => {
      const { id, publicId, token } = await create();
      let late: ReturnType<typeof send> | undefined;
      await db.transaction(async (tx) => {
        await publishEvent(tx, publicId, token, 30);
        late = send(token, { title: 'Other' });
        await isWaiting();
      });
      expect(await late).toMatchObject({ status: 'published', title: 'Party' });
      expect(await read(id)).toMatchObject({ status: 'published', title: 'Party' });
    });
  });

  describe('publishing', () => {
    test('opens the event for guests, and its data follows the date of the event', async () => {
      const { id, publicId, token } = await create({ endsAt: inDays(8) });
      const guest = newToken();
      expect(await createResponse(db, publicId, guest, newResponseInput())).toBeUndefined();
      const published = await publishEvent(db, publicId, token, 10);
      expect(published).toMatchObject({ id, status: 'published' });
      const { endsAt, deleteAfter } = await read(id);
      expect(deleteAfter.getTime() - (endsAt?.getTime() ?? 0)).toBe(10 * DAY);
      expect(await createResponse(db, publicId, guest, newResponseInput())).toBeTypeOf('object');
    });

    test('twice changes nothing, also with another setting of the operator', async () => {
      const { id, publicId, token } = await create();
      await publishEvent(db, publicId, token, 10);
      const before = await read(id);
      expect(await publishEvent(db, publicId, token, 99)).toMatchObject({ status: 'published' });
      expect(await read(id)).toEqual(before);
      const cancelled = await create({ status: 'cancelled' });
      await publishEvent(db, cancelled.publicId, cancelled.token, 10);
      expect((await read(cancelled.id)).status).toBe('cancelled');
    });

    test('needs a start in the future, by the clock of Postgres', async () => {
      const { id, publicId, token } = await create();
      await db
        .update(event)
        .set({ startsAt: sql`now() - interval '1 second'` })
        .where(eq(event.id, id));
      const before = await read(id);
      vi.spyOn(Date, 'now').mockReturnValue(inDays(-365).getTime());
      expect(await publishEvent(db, publicId, token, 30)).toBe('past');
      expect(await read(id)).toEqual(before);
    });

    test('needs the link of exactly this event', async () => {
      const [a, b] = [await create(), await create()];
      for (const token of [b.token, newToken()]) {
        expect(await publishEvent(db, a.publicId, token, 30)).toBeUndefined();
      }
      expect(await publishEvent(db, '\0', a.token, 30)).toBeUndefined();
      await age(a.id, 15);
      expect(await publishEvent(db, a.publicId, a.token, 30)).toBeUndefined();
      expect((await read(a.id)).status).toBe('draft');
      expect((await read(b.id)).status).toBe('draft');
    });
  });

  describe('editing', () => {
    const edit = (
      { publicId, token }: { publicId: string; token: string },
      values: Partial<NewEvent>,
      of: 'draft' | 'published' = 'published',
      retentionDays = 30
    ) => changeHostedEvent(db, publicId, token, input(values), of, retentionDays);

    test('gives a draft 14 more days', async () => {
      const draft = await create();
      await age(draft.id, 13);
      expect(await edit(draft, { title: 'Other' }, 'draft')).toMatchObject({ status: 'draft' });
      const stored = await read(draft.id);
      expect(stored.title).toBe('Other');
      expect(daysLeft(stored)).toBeCloseTo(14, 1);
    });

    test('changes a published event until it starts, and not after that', async () => {
      const published = await create({ status: 'published' });
      const startsAt = inDays(20);
      expect(await edit(published, { title: 'Later', startsAt })).toMatchObject({
        ...{ title: 'Later', status: 'published' },
        deleteAfter: new Date(startsAt.getTime() + 30 * DAY)
      });
      await db
        .update(event)
        .set({ startsAt: sql`now() - interval '1 second'` })
        .where(eq(event.id, published.id));
      const before = await read(published.id);
      vi.spyOn(Date, 'now').mockReturnValue(inDays(-365).getTime());
      expect(await edit(published, { title: 'Too late' })).toBe('closed');
      expect(await read(published.id)).toEqual(before);
    });

    test('keeps the date of deletion that guests were told while the date stays', async () => {
      const startsAt = inDays(5);
      const { id, publicId, token, deleteAfter } = await create({ status: 'published', startsAt });
      await edit({ publicId, token }, { title: 'Other', startsAt }, 'published', 99);
      expect(await read(id)).toMatchObject({ title: 'Other', deleteAfter });
    });

    test('changes no cancelled event', async () => {
      const cancelled = await create({ status: 'cancelled' });
      expect(await edit(cancelled, { title: 'Other' })).toBe('closed');
      expect((await read(cancelled.id)).title).toBe('Party');
    });

    test('with a form for the draft changes nothing once the event is published', async () => {
      const draft = await create();
      let late: ReturnType<typeof edit> | undefined;
      await db.transaction(async (tx) => {
        await publishEvent(tx, draft.publicId, draft.token, 30);
        late = edit(draft, { title: 'Other' }, 'draft');
        await isWaiting();
      });
      expect(await late).toBe('published');
      expect(await read(draft.id)).toMatchObject({ status: 'published', title: 'Party' });
    });

    test('needs the link of exactly this event', async () => {
      const [a, b] = [await create({ status: 'published' }), await create()];
      expect(await edit({ ...a, token: b.token }, { title: 'Other' })).toBeUndefined();
      expect(await edit({ ...a, token: newToken() }, { title: 'Other' })).toBeUndefined();
      expect(await edit({ ...a, publicId: '\0' }, { title: 'Other' })).toBeUndefined();
      expect((await read(a.id)).title).toBe('Party');
      expect((await read(b.id)).title).toBe('Party');
    });

    test('is no longer possible when the link is revoked in the same moment', async () => {
      const draft = await create();
      let late: ReturnType<typeof edit> | undefined;
      await db.transaction(async (tx) => {
        // The same order as in `revokeHostLink`.
        await tx.select().from(event).where(eq(event.id, draft.id)).for('update');
        late = edit(draft, { title: 'Other' }, 'draft');
        await isWaiting();
        await tx
          .update(hostLink)
          .set({ revokedAt: new Date() })
          .where(eq(hostLink.tokenHash, hashToken(draft.token)));
      });
      expect(await late).toBeUndefined();
      expect((await read(draft.id)).title).toBe('Party');
    });

    test('with fewer companions leaves the stored responses as they are', async () => {
      const { id, publicId, token } = await create({ status: 'published' });
      const response = newResponseInput({ companionAdults: 3 });
      await createResponse(db, publicId, newToken(), response);
      await edit({ publicId, token }, { maxCompanions: 1 });
      expect((await read(id)).maxCompanions).toBe(1);
      expect(await listResponses(db, id)).toEqual([{ ...response, late: false }]);
    });
  });

  test('publishing, editing and the first form at the same moment never mix', async () => {
    for (let round = 0; round < 10; round++) {
      const { id, publicId, token } = await create();
      const [, taken, edited] = await Promise.all([
        publishEvent(db, publicId, token, 30),
        send(token, { title: 'Taken', hostName: 'Taken' }),
        changeHostedEvent(
          ...([db, publicId, token] as const),
          ...([input({ title: 'Edited', hostName: 'Edited' }), 'draft', 30] as const)
        )
      ]);
      const stored = await read(id);
      expect(stored.status).toBe('published');
      expect(daysLeft(stored)).toBeCloseTo(37, 1);
      expect([
        ['Party', 'Kim'],
        ['Taken', 'Taken'],
        ['Edited', 'Edited']
      ]).toContainEqual([stored.title, stored.hostName]);
      // Nobody hears that a change was stored that is not.
      if (stored.title === 'Party') {
        expect(taken?.status).toBe('published');
        expect(edited).toBe('published');
      }
    }
  });

  test('the time of a draft follows the clock of Postgres', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(inDays(-365).getTime());
    const RealDate = Date;
    const wrong = inDays(0).getTime();
    vi.stubGlobal(
      'Date',
      class extends RealDate {
        constructor(...values: []) {
          super(...((values.length > 0 ? values : [wrong]) as []));
        }
      }
    );
    try {
      const { id, publicId, token } = await create({ startsAt: new RealDate('2099-01-01') });
      const left = async () => {
        const { rows } = await pool.query<{ days: number }>(
          `select (extract(epoch from delete_after - now()) / 86400)::float8 as days
           from event where id = $1`,
          [id]
        );
        return rows[0]?.days;
      };
      expect(await left()).toBeCloseTo(14, 1);
      await changeHostedEvent(db, publicId, token, input(), 'draft', 30);
      expect(await left()).toBeCloseTo(14, 1);
      expect(await findHostedEvent(db, publicId, token)).toBeDefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
