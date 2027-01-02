import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { formatEventTime } from '#lib/event-time.ts';
import { createEvent, updateEvent, type NewEvent } from '#lib/server/db/events.ts';
import { migrateDatabase } from '#lib/server/db/migrate.ts';
import {
  answer,
  asset,
  companion,
  event,
  fileDeletion,
  guestLink,
  hostLink,
  household,
  invitee,
  question,
  response
} from '#lib/server/db/schema.ts';
import { newStorageKey } from '#lib/server/picture-files.ts';
import { hashToken, newToken } from '#lib/server/token.ts';
import { POSTGRES_VERSIONS, usePostgres } from './postgres.ts';

const DAY = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 30;
const startsAt = new Date('2027-06-12T16:00:00Z');
const after = (date: Date, days: number) => new Date(date.getTime() + days * DAY);

const party: NewEvent = {
  title: 'Party',
  theme: 'plain',
  locale: 'de',
  startsAt,
  timezone: 'Europe/Zurich',
  hostName: 'Kim',
  status: 'published'
};

describe.each(POSTGRES_VERSIONS)('schema on Postgres %i', (version) => {
  const postgres = usePostgres(version);
  let pool: Pool;
  let db: NodePgDatabase;

  beforeAll(async () => {
    const url = await postgres.createDatabase();
    await migrateDatabase(url);
    pool = new Pool({ connectionString: url });
    db = drizzle({ client: pool });
  });

  afterAll(async () => {
    await pool.end();
  });

  let links = 0;
  const newEvent = (values: Partial<NewEvent> = {}) =>
    createEvent(db, { ...party, ...values }, RETENTION_DAYS);
  const newLink = (eventId: string, values: Partial<typeof hostLink.$inferInsert> = {}) =>
    db.insert(hostLink).values({ eventId, tokenHash: `hash ${++links}`, ...values });
  const newResponse = async (
    eventId: string,
    values: Partial<typeof response.$inferInsert> = {}
  ) => {
    const [row] = await db
      .insert(response)
      .values({
        eventId,
        guestName: 'Ada',
        status: 'yes',
        editTokenHash: `hash ${++links}`,
        ...values
      })
      .returning();
    if (!row) throw new Error('No response was created');
    return row;
  };

  const newQuestion = async (
    eventId: string,
    values: Partial<typeof question.$inferInsert> = {}
  ) => {
    const [row] = await db
      .insert(question)
      .values({ eventId, label: 'How?', type: 'text', position: 1, ...values })
      .returning();
    if (!row) throw new Error('No question was created');
    return row;
  };

  const newHousehold = async (eventId: string) => {
    const [row] = await db.insert(household).values({ eventId, position: 1 }).returning();
    if (!row) throw new Error('No household was created');
    return row.id;
  };

  const newPicture = (eventId: string, values: Partial<typeof asset.$inferInsert> = {}) =>
    db.insert(asset).values({ eventId, kind: 'picture', storageKey: newStorageKey(), ...values });

  const CHECK = '23514';
  const TOO_LONG = '22001';
  const NOT_NULL = '23502';
  const UNIQUE = '23505';
  const FOREIGN_KEY = '23503';
  const rejects = (query: PromiseLike<unknown>, code: string, constraint?: string) =>
    expect(query).rejects.toMatchObject({
      cause: expect.objectContaining(constraint ? { code, constraint } : { code }) as unknown
    });

  describe('the database rejects', () => {
    test('a second picture, and one with unknown values', async () => {
      const { id } = await newEvent();
      await rejects(newPicture(id, { kind: 'film' as 'picture' }), CHECK, 'asset_kind_check');
      await rejects(newPicture(id, { focus: 'left' as 'top' }), CHECK, 'asset_focus_check');
      await rejects(newPicture(id, { alt: 'x'.repeat(201) }), TOO_LONG);
      for (const storageKey of ['', '../secret', 'A'.repeat(32), `${'a'.repeat(32)}\n`]) {
        await rejects(newPicture(id, { storageKey }), CHECK, 'asset_storage_key_check');
      }
      const storageKey = newStorageKey();
      await newPicture(id, { storageKey });
      await rejects(newPicture(id), UNIQUE, 'asset_event_id_kind_unique');
      const other = await newEvent();
      await rejects(newPicture(other.id, { storageKey }), UNIQUE, 'asset_storage_key_key');
    });

    test('an unknown event status', () =>
      rejects(newEvent({ status: 'open' as 'draft' }), CHECK, 'event_status_check'));

    test('an unknown meaning of silence', () =>
      rejects(
        newEvent({ silenceMeans: 'yes' as 'no', rsvpDate: '2027-06-01' }),
        CHECK,
        'event_silence_means_check'
      ));

    test('an end before the start', () =>
      rejects(
        newEvent({ endsAt: new Date(startsAt.getTime() - 1) }),
        CHECK,
        'event_ends_after_start_check'
      ));

    test('an end more than 30 days after the start', () =>
      rejects(
        newEvent({ endsAt: new Date(after(startsAt, 30).getTime() + 1) }),
        CHECK,
        'event_max_duration_check'
      ));

    test('an event without a start', async () => {
      const { id } = await newEvent();
      await rejects(
        db
          .update(event)
          .set({ startsAt: null as unknown as Date })
          .where(eq(event.id, id)),
        NOT_NULL
      );
    });

    test.each([-1, 11])('%i companions', (maxCompanions) =>
      rejects(newEvent({ maxCompanions }), CHECK, 'event_max_companions_check')
    );

    test('a response that belongs neither to a guest nor to the host', async () => {
      const { id } = await newEvent();
      const [entryKey, constraint] = [randomUUID(), 'response_origin_check'];
      await rejects(newResponse(id, { editTokenHash: null }), CHECK, constraint);
      await rejects(newResponse(id, { editTokenHash: null, entryKey }), CHECK, constraint);
      await rejects(newResponse(id, { entryKey }), CHECK, constraint);
    });

    test('two entries of a host from the same form, but only for one event', async () => {
      const [one, two] = [await newEvent(), await newEvent()];
      const entry = { editTokenHash: null, addedByHost: true, entryKey: randomUUID() };
      await newResponse(one.id, entry);
      await rejects(newResponse(one.id, entry), UNIQUE);
      await newResponse(two.id, entry);
      // Nobody has a link for them, so there can be many without a hash.
      await newResponse(one.id, { ...entry, entryKey: randomUUID() });
    });

    test('an unknown response status', async () => {
      const { id } = await newEvent();
      await rejects(newResponse(id, { status: 'late' as 'yes' }), CHECK, 'response_status_check');
    });

    test.each([
      ['title', 121],
      ['hostName', 81],
      ['locationName', 81],
      ['description', 4001],
      ['address', 501],
      ['theme', 51],
      ['highlight', 101],
      ['locale', 36]
    ])('an event whose %s has %i characters', (field, length) =>
      rejects(newEvent({ [field]: 'x'.repeat(length) }), TOO_LONG)
    );

    test('a time zone with 65 characters', async () => {
      // createEvent and updateEvent already reject it, so this asks the database directly.
      const { id } = await newEvent();
      const timezone = 'x'.repeat(65);
      await rejects(db.update(event).set({ timezone }).where(eq(event.id, id)), TOO_LONG);
    });

    test('a label, guest name, note or companion name that is too long', async () => {
      const { id } = await newEvent();
      await rejects(newLink(id, { label: 'x'.repeat(81) }), TOO_LONG);
      await rejects(newResponse(id, { guestName: 'x'.repeat(81) }), TOO_LONG);
      await rejects(newResponse(id, { note: 'x'.repeat(501) }), TOO_LONG);
      const { id: responseId } = await newResponse(id);
      await rejects(db.insert(companion).values({ responseId, name: 'x'.repeat(81) }), TOO_LONG);
    });

    test('a public ID or token hash that already exists', async () => {
      const { id, publicId } = await newEvent();
      const other = await newEvent();
      await rejects(db.update(event).set({ publicId }).where(eq(event.id, other.id)), UNIQUE);
      await newLink(id, { tokenHash: 'same' });
      await rejects(newLink(other.id, { tokenHash: 'same' }), UNIQUE);
      await newResponse(id, { editTokenHash: 'same' });
      await rejects(newResponse(other.id, { editTokenHash: 'same' }), UNIQUE);
    });

    test('a question that no form offers', async () => {
      const { id } = await newEvent();
      const choice = { type: 'choice' as const };
      const cases: [Partial<typeof question.$inferInsert>, string][] = [
        [{ type: 'file' as 'text' }, 'question_type_check'],
        [{ position: 0 }, 'question_position_check'],
        [{ position: 6 }, 'question_position_check'],
        [choice, 'question_options_check'],
        [{ ...choice, options: [] }, 'question_options_check'],
        [{ ...choice, options: ['a'] }, 'question_options_check'],
        [{ ...choice, options: [...'abcdefghi'] }, 'question_options_check'],
        [{ options: ['a', 'b'] }, 'question_options_check'],
        [{ type: 'diet', required: true }, 'question_diet_optional_check']
      ];
      for (const [values, constraint] of cases) {
        await rejects(newQuestion(id, values), CHECK, constraint);
      }
      await rejects(newQuestion(id, { label: 'x'.repeat(201) }), TOO_LONG);
      const options = ['x'.repeat(81), 'b'];
      await rejects(newQuestion(id, { ...choice, options }), TOO_LONG);
    });

    test('an answer that is too long, exists already or belongs to another event', async () => {
      const [one, two] = [await newEvent(), await newEvent()];
      const [responseId, questionId] = [
        (await newResponse(one.id)).id,
        (await newQuestion(one.id)).id
      ];
      const add = (values: Partial<typeof answer.$inferInsert> = {}) =>
        db
          .insert(answer)
          .values({ eventId: one.id, responseId, questionId, value: 'x', ...values });
      await rejects(add({ value: 'x'.repeat(501) }), TOO_LONG);
      await add();
      await rejects(add(), UNIQUE);
      const foreign = { question: await newQuestion(two.id), response: await newResponse(two.id) };
      for (const values of [
        { questionId: foreign.question.id },
        { responseId: foreign.response.id },
        { questionId: foreign.question.id, eventId: two.id },
        { responseId: foreign.response.id, eventId: two.id },
        { eventId: two.id, responseId: foreign.response.id, questionId }
      ]) {
        await rejects(add(values), FOREIGN_KEY);
      }
    });

    test('a household of another event, and one for somebody who is on no list', async () => {
      const [one, two] = [await newEvent(), await newEvent()];
      const [own, foreign] = [await newHousehold(one.id), await newHousehold(two.id)];
      const missing = '00000000-0000-4000-8000-000000000000';
      for (const householdId of [foreign, missing]) {
        await rejects(newResponse(one.id, { householdId }), FOREIGN_KEY);
      }
      const { id } = await newResponse(one.id, { householdId: own });
      const change = (values: Partial<typeof response.$inferInsert>) =>
        db.update(response).set(values).where(eq(response.id, id));
      await rejects(change({ householdId: foreign }), FOREIGN_KEY);
      await rejects(change({ eventId: two.id }), FOREIGN_KEY);
      await rejects(change({ notOnList: true }), CHECK, 'response_household_check');
      await change({ notOnList: true, householdId: null });
      await rejects(change({ householdId: own }), CHECK, 'response_household_check');
    });

    test('a personal link to nothing, to two things or to another event', async () => {
      const [one, two] = [await newEvent(), await newEvent()];
      const [householdId, foreign] = [await newHousehold(one.id), await newHousehold(two.id)];
      const { id: responseId } = await newResponse(one.id);
      const add = (values: Partial<typeof guestLink.$inferInsert>) =>
        db.insert(guestLink).values({ eventId: one.id, tokenHash: `hash ${++links}`, ...values });
      const constraint = 'guest_link_target_check';
      await rejects(add({}), CHECK, constraint);
      await rejects(add({ householdId, responseId }), CHECK, constraint);
      await rejects(add({ householdId: foreign }), FOREIGN_KEY);
      await rejects(add({ eventId: two.id, responseId }), FOREIGN_KEY);
      await add({ householdId, tokenHash: 'personal' });
      await rejects(add({ householdId, tokenHash: 'personal' }), UNIQUE);
    });

    test('a second response over a personal link, and one that belongs elsewhere', async () => {
      const [one, two] = [await newEvent(), await newEvent()];
      const [own, other] = [await newHousehold(one.id), await newHousehold(one.id)];
      const foreign = await newHousehold(two.id);
      await newResponse(one.id, { householdId: own, viaHouseholdId: own });
      await rejects(newResponse(one.id, { householdId: own, viaHouseholdId: own }), UNIQUE);
      const constraint = 'response_via_household_check';
      await rejects(
        newResponse(one.id, { householdId: own, viaHouseholdId: other }),
        CHECK,
        constraint
      );
      await rejects(
        newResponse(one.id, { notOnList: true, viaHouseholdId: other }),
        CHECK,
        constraint
      );
      await rejects(newResponse(one.id, { viaHouseholdId: foreign }), FOREIGN_KEY);
    });

    test('rows that belong to nothing', async () => {
      const missing = '00000000-0000-4000-8000-000000000000';
      await rejects(newLink(missing), FOREIGN_KEY);
      await rejects(newResponse(missing), FOREIGN_KEY);
      await rejects(db.insert(companion).values({ responseId: missing }), FOREIGN_KEY);
    });
  });

  test.each(['Mars/Phobos', '+01:00', '', 'Europe/Zurich '])(
    'the unknown time zone %j is neither created nor updated',
    async (timezone) => {
      const message = 'The time zone is not a known IANA name';
      const { id } = await newEvent();
      const count = () => db.$count(event);
      const before = await count();
      await expect(newEvent({ timezone })).rejects.toThrow(message);
      expect(await count()).toBe(before);

      const change = updateEvent(db, id, { title: 'Summer', timezone }, RETENTION_DAYS);
      await expect(change).rejects.toThrow(message);
      const [stored] = await db.select().from(event).where(eq(event.id, id));
      expect(stored).toMatchObject({ title: 'Party', timezone: 'Europe/Zurich' });
    }
  );

  test('an event can move to another time zone', async () => {
    const { id } = await newEvent();
    const moved = await updateEvent(db, id, { timezone: 'Asia/Tokyo' }, RETENTION_DAYS);
    expect(moved?.timezone).toBe('Asia/Tokyo');
  });

  test('values exactly at the limits are accepted', async () => {
    const limits = {
      title: 'ä'.repeat(120),
      hostName: 'ä'.repeat(80),
      description: 'ä'.repeat(4000),
      maxCompanions: 10,
      endsAt: after(startsAt, 30)
    };
    const created = await newEvent(limits);
    expect(created).toMatchObject(limits);
    const texts = { guestName: 'ä'.repeat(80), note: 'ä'.repeat(500) };
    const { id: responseId, ...stored } = await newResponse(created.id, texts);
    expect(stored).toMatchObject(texts);
    const options = Array.from({ length: 8 }, (_, index) => `${index}${'ä'.repeat(79)}`);
    const longest = { label: 'ä'.repeat(200), type: 'choice' as const, options, position: 5 };
    const { id: questionId, ...asked } = await newQuestion(created.id, longest);
    expect(asked).toMatchObject(longest);
    const value = 'ä'.repeat(500);
    await db.insert(answer).values({ eventId: created.id, responseId, questionId, value });
    expect(await newEvent({ maxCompanions: 0, endsAt: startsAt })).toMatchObject({
      endsAt: startsAt,
      silenceMeans: 'open'
    });
  });

  test('every event gets its own public ID with 128 bits', async () => {
    const ids = [(await newEvent()).publicId, (await newEvent()).publicId];
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) {
      expect(id).toMatch(/^[\w-]{22}$/);
      expect(Buffer.from(id, 'base64url')).toHaveLength(16);
    }
  });

  test('deleting a household keeps its responses, which only lose their household', async () => {
    const { id } = await newEvent();
    const [gone, kept] = [await newHousehold(id), await newHousehold(id)];
    const before = [
      await newResponse(id, { householdId: gone }),
      await newResponse(id, { householdId: gone }),
      await newResponse(id, { householdId: kept }),
      await newResponse(id, { notOnList: true })
    ];
    await db.delete(household).where(eq(household.id, gone));
    for (const [index, row] of before.entries()) {
      const [after] = await db.select().from(response).where(eq(response.id, row.id));
      expect(after).toEqual({ ...row, householdId: index < 2 ? null : row.householdId });
    }
  });

  test('deleting a household or somebody of it only takes away what led to them', async () => {
    const { id } = await newEvent();
    const householdId = await newHousehold(id);
    const people = await db
      .insert(invitee)
      .values([1, 2].map((position) => ({ householdId, name: 'Cem', position })))
      .returning();
    const [guest, other] = people.map((person) => person.id);
    const before = await newResponse(id, {
      ...{ householdId, viaHouseholdId: householdId, inviteeId: guest }
    });
    await db.insert(companion).values({ responseId: before.id, name: 'Bob', inviteeId: other });
    await db.insert(guestLink).values({ eventId: id, householdId, tokenHash: `hash ${++links}` });
    const read = async () => ({
      responses: await db.select().from(response).where(eq(response.id, before.id)),
      companions: (
        await db.select().from(companion).where(eq(companion.responseId, before.id))
      ).map(({ name, inviteeId }) => ({ name, inviteeId }))
    });
    await db.delete(invitee).where(eq(invitee.id, guest ?? ''));
    expect(await read()).toEqual({
      responses: [{ ...before, inviteeId: null }],
      companions: [{ name: 'Bob', inviteeId: other }]
    });
    await db.delete(household).where(eq(household.id, householdId));
    expect(await read()).toEqual({
      responses: [{ ...before, inviteeId: null, householdId: null, viaHouseholdId: null }],
      companions: [{ name: 'Bob', inviteeId: null }]
    });
    expect(await db.$count(guestLink, eq(guestLink.eventId, id))).toBe(0);
  });

  test('deleting an event leaves no rows behind in any table', async () => {
    const fill = async () => {
      const { id } = await newEvent();
      await newLink(id);
      const householdId = await newHousehold(id);
      await db.insert(invitee).values({ householdId, name: 'Cem', position: 1 });
      const { id: responseId } = await newResponse(id, { householdId });
      await db.insert(companion).values({ responseId, name: 'Bob' });
      await db
        .insert(guestLink)
        .values({ eventId: id, householdId, tokenHash: hashToken(newToken()) });
      const { id: questionId } = await newQuestion(id);
      await db.insert(answer).values({ eventId: id, responseId, questionId, value: 'By train' });
      await newPicture(id);
      return id;
    };
    // Counts every table of the schema, so that a new table cannot be forgotten here.
    const count = async () => {
      const { rows } = await pool.query<{ name: string; rows: number }>(
        "select table_name as name, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I', table_name), false, true, '')))[1]::text::int as rows from information_schema.tables where table_schema = 'public' order by 1"
      );
      return Object.fromEntries(rows.map((row) => [row.name, row.rows]));
    };

    await db.delete(event);
    await db.delete(fileDeletion);
    const kept = await fill();
    const one = await count();
    expect(one).toEqual({
      ...{
        answer: 1,
        asset: 1,
        companion: 1,
        event: 1,
        guest_link: 1,
        host_link: 1,
        question: 1,
        response: 1
      },
      ...{ household: 1, invitee: 1, file_deletion: 0 }
    });

    const removed = await fill();
    expect(await count()).toEqual({
      ...{
        answer: 2,
        asset: 2,
        companion: 2,
        event: 2,
        guest_link: 2,
        host_link: 2,
        question: 2,
        response: 2
      },
      ...{ household: 2, invitee: 2, file_deletion: 0 }
    });
    await db.delete(event).where(eq(event.id, removed));
    // Only the names of the two files stay, until the files are deleted. They tell nothing else.
    expect(await count()).toEqual({ ...one, file_deletion: 2 });
    expect(await db.select({ id: event.id }).from(event)).toEqual([{ id: kept }]);
  });

  describe('delete_after', () => {
    test('counts from the end, or from the start if there is no end', async () => {
      const endsAt = after(startsAt, 2);
      expect((await newEvent({ endsAt })).deleteAfter).toEqual(after(endsAt, RETENTION_DAYS));
      expect((await newEvent()).deleteAfter).toEqual(after(startsAt, RETENTION_DAYS));
    });

    test('is 14 days after the last change for a draft', async () => {
      const draft = await newEvent({ status: 'draft' });
      expect(draft.deleteAfter).toEqual(after(draft.updatedAt, 14));

      await new Promise((resolve) => setTimeout(resolve, 5));
      const changed = await updateEvent(db, draft.id, { title: 'Summer' }, RETENTION_DAYS);
      expect(changed?.updatedAt.getTime()).toBeGreaterThan(draft.updatedAt.getTime());
      expect(changed?.deleteAfter).toEqual(after(changed?.updatedAt ?? startsAt, 14));
    });

    test('follows every change of the date, and publishing', async () => {
      const { id } = await newEvent({ status: 'draft' });
      const update = async (changes: Partial<NewEvent>) =>
        (await updateEvent(db, id, changes, RETENTION_DAYS))?.deleteAfter;
      const later = after(startsAt, 5);

      expect(await update({ status: 'published' })).toEqual(after(startsAt, RETENTION_DAYS));
      expect(await update({ startsAt: later })).toEqual(after(later, RETENTION_DAYS));
      expect(await update({ endsAt: after(later, 1) })).toEqual(after(later, 1 + RETENTION_DAYS));
      expect(await update({ endsAt: null })).toEqual(after(later, RETENTION_DAYS));
      expect(await update({ status: 'cancelled' })).toEqual(after(later, RETENTION_DAYS));
    });

    test('keeps the announced date when beginning and end stay the same', async () => {
      const { id, deleteAfter } = await newEvent();
      const same = await updateEvent(db, id, { title: 'Summer', startsAt }, 1);
      expect(same).toMatchObject({ title: 'Summer', deleteAfter });
      // Neither a cancellation nor taking it back changes what guests were told.
      for (const status of ['cancelled', 'published'] as const) {
        const changed = await updateEvent(db, id, { status }, 1);
        expect(changed).toMatchObject({ status, deleteAfter });
      }
      const moved = await updateEvent(db, id, { startsAt: after(startsAt, 1) }, 1);
      expect(moved?.deleteAfter).toEqual(after(startsAt, 2));
    });

    test('is not set for an event that does not exist', async () => {
      const missing = '00000000-0000-4000-8000-000000000000';
      expect(await updateEvent(db, missing, { title: 'Summer' }, RETENTION_DAYS)).toBeUndefined();
    });
  });

  test('18:00 in Zurich is shown as 18:00 before and after the clocks change', async () => {
    const client = await pool.connect();
    try {
      // The result must not depend on the time zone of the connection.
      await client.query("set time zone 'Asia/Tokyo'");
      const tx = drizzle({ client });
      for (const local of [
        '2027-03-27T18:00:00+01:00',
        '2027-03-28T18:00:00+02:00',
        '2027-10-30T18:00:00+02:00',
        '2027-10-31T18:00:00+01:00'
      ]) {
        const { id } = await createEvent(tx, { ...party, startsAt: new Date(local) }, 30);
        const [stored] = await tx.select().from(event).where(eq(event.id, id));
        expect(stored && formatEventTime(stored.startsAt, stored.timezone, 'de-CH')).toBe('18:00');
      }
    } finally {
      client.release(true);
    }
  });
});
