import { changeAsHost, statesOf } from '../response.ts';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { eventValues } from '#lib/server/event-form.ts';
import { updateEvent, type Changed, type Event, type NewEvent } from '#lib/server/db/events.ts';
import {
  changeHostedEvent,
  createEventWithHostLink,
  publishEvent
} from '#lib/server/db/host-links.ts';
import { migrateDatabase } from '#lib/server/db/migrate.ts';
import {
  announceFiles,
  changePicture,
  findOwnPicture,
  removePicture,
  storePicture
} from '#lib/server/db/pictures.ts';
import {
  findPreview,
  findPreviewSource,
  findStoredPreview,
  storePreview,
  type PreviewSource
} from '#lib/server/db/previews.ts';
import { fileNamesOf, newStorageKey, previewNameOf } from '#lib/server/picture-files.ts';
import { newToken } from '#lib/server/token.ts';
import { inDays } from '../party.ts';
import { POSTGRES_VERSIONS, usePostgres } from './postgres.ts';

// Which picture for chats belongs to an event at any moment, without making one.

const VALUES: NewEvent = {
  ...{ title: 'Party', theme: 'plakat', locale: 'de', hostName: 'Kim', status: 'published' },
  ...{ startsAt: new Date('2099-06-12T16:00:00Z'), timezone: 'Europe/Zurich' },
  ...{ locationName: 'Garden', address: 'Street 1', description: 'Bring cake' }
};

describe.each(POSTGRES_VERSIONS)('pictures for chats on Postgres %i', (version) => {
  const postgres = usePostgres(version);
  let pool: Pool;
  let db: NodePgDatabase;
  let right: Parameters<typeof storePicture>[1];
  let event: Event;

  beforeAll(async () => {
    const url = await postgres.createDatabase();
    await migrateDatabase(url);
    pool = new Pool({ connectionString: url });
    db = drizzle({ client: pool });
  });
  afterAll(() => pool.end());

  const create = async (values: Partial<NewEvent> = {}) => {
    const token = newToken();
    const created = await createEventWithHostLink(db, { ...VALUES, ...values }, token, 30);
    if (!created) throw new Error('The event was not created');
    event = created;
    right = { publicId: created.publicId, token, retentionDays: 30 };
  };
  beforeEach(() => create());
  afterEach(async () => {
    await pool.query('delete from event');
    await pool.query('delete from file_deletion');
  });

  const list = async () =>
    (
      await pool.query<{ name: string }>(
        'select file_name as name from file_deletion where not_before <= now() order by 1'
      )
    ).rows.map(({ name }) => name);
  const source = async () => {
    const found = await findPreviewSource(db, event.id);
    if (!found) throw new Error('No picture is due');
    return found;
  };
  /** Stores a picture for chats as if it had been made for a state of the event. */
  const make = async (made?: PreviewSource) => {
    const of = made ?? (await source());
    const storageKey = newStorageKey();
    const fileName = previewNameOf(storageKey);
    await announceFiles(db, [fileName]);
    return { fileName, stored: await storePreview(db, event.id, of, { storageKey, fileName }) };
  };
  const addPicture = async () => {
    const storageKey = newStorageKey();
    const fileNames = fileNamesOf(storageKey);
    await announceFiles(db, fileNames);
    const details = { alt: null, focus: 'center' as const };
    return storePicture(db, right, { storageKey, fileNames, ...details });
  };
  const change = (values: Partial<NewEvent>) => updateEvent(db, event.id, values, 30);

  test('contains what it needs and nothing of the place', async () => {
    const found = await source();
    expect(found).toEqual({
      ...{ title: 'Party', theme: 'plakat', themeVariant: 1, locale: 'de' },
      ...{ startsAt: VALUES.startsAt, timezone: 'Europe/Zurich' },
      ...{ storageKey: null, focus: null }
    });
  });

  test('belongs to a published event, for everybody who can open that', async () => {
    const { stored } = await make();
    expect(stored).toBe('stored');
    const preview = await findPreview(db, event.publicId);
    expect(await findStoredPreview(db, event.publicId, preview?.id ?? '')).toBeDefined();
    // Once there is one, none is due.
    expect(await findPreviewSource(db, event.id)).toBeUndefined();
    // Neither one shows up in place of the other.
    expect(await findOwnPicture(db, event.id)).toBeUndefined();
    await addPicture();
    const picture = await findOwnPicture(db, event.id);
    expect(await findStoredPreview(db, event.publicId, picture?.id ?? '')).toBeUndefined();
  });

  test('is found neither with a wrong address nor for a draft or after the deadline', async () => {
    await make();
    const { id = '' } = (await findPreview(db, event.publicId)) ?? {};
    for (const [publicId, wrong] of [
      [event.publicId, 'x'],
      [event.publicId, crypto.randomUUID()],
      ['other', id],
      ["'", id]
    ] as const) {
      expect(await findStoredPreview(db, publicId, wrong)).toBeUndefined();
    }
    for (const over of ["status = 'draft'", 'delete_after = now()']) {
      await pool.query(`update event set status = 'published', delete_after = '2100-01-01'`);
      await pool.query(`update event set ${over}`);
      expect(await findPreview(db, event.publicId)).toBeUndefined();
      expect(await findStoredPreview(db, event.publicId, id)).toBeUndefined();
      expect(await findPreviewSource(db, event.id)).toBeUndefined();
    }
  });

  test('a draft has none, and one is due once it is published', async () => {
    await create({ status: 'draft' });
    expect(await findPreviewSource(db, event.id)).toBeUndefined();
    expect(await change({ title: 'Other' })).toMatchObject({ previewDue: false });
    const published = await publishEvent(db, event.publicId, right.token, 30);
    expect(published).toMatchObject({ previewDue: true });
    // The second form changes nothing.
    const again = await publishEvent(db, event.publicId, right.token, 30);
    expect(again).not.toMatchObject({ previewDue: true });
  });

  test.each<[string, Partial<NewEvent>]>([
    ['title', { title: 'Other' }],
    ['day', { startsAt: new Date('2099-06-13T16:00:00Z') }],
    ['time zone, when the day is another one', { timezone: 'Pacific/Kiritimati' }],
    ['template', { theme: 'briefkarte' }],
    ['colours', { themeVariant: 2 }],
    ['language', { locale: 'en-GB' }]
  ])('a new %s removes the old one in the same step', async (_, values) => {
    const { fileName } = await make();
    expect(await change(values)).toMatchObject({ previewDue: true });
    expect(await findPreview(db, event.publicId)).toBeUndefined();
    expect(await list()).toEqual([fileName]);
  });

  test('what it does not show leaves it as it is', async () => {
    await make();
    const before = await findPreview(db, event.publicId);
    for (const values of [
      {},
      { ...VALUES },
      { hostName: 'Ada', locationName: 'Lake', address: 'Street 2', description: 'No cake' },
      { startsAt: new Date('2099-06-12T17:00:00Z'), endsAt: new Date('2099-06-14T17:00:00Z') },
      { timezone: 'Europe/London', highlight: '40', maxCompanions: 3 }
    ]) {
      expect(await change(values)).toMatchObject({ previewDue: false });
    }
    expect(await findPreview(db, event.publicId)).toEqual(before);
    expect(await list()).toEqual([]);
  });

  test('any saving asks for one that is missing, until the event starts', async () => {
    expect(await change({})).toMatchObject({ previewDue: true });
    expect(await change({ hostName: 'Ada' })).toMatchObject({ previewDue: true });
    await addPicture();
    const { id = '' } = (await findOwnPicture(db, event.id)) ?? {};
    const details = { alt: 'Cake', focus: 'center' as const };
    expect(await changePicture(db, right, id, details)).toMatchObject({ previewDue: true });
    await make();
    expect(await change({})).toMatchObject({ previewDue: false });
    for (const over of ["starts_at = now() - interval '1 hour'", "status = 'cancelled'"]) {
      await create();
      await pool.query(`update event set ${over} where id = $1`, [event.id]);
      expect(await change({})).toMatchObject({ previewDue: false });
    }
  });

  test('a title that looks the same in it leaves it as it is', async () => {
    await make();
    const before = await findPreview(db, event.publicId);
    for (const title of ['Party \u{1F389}', ' Party\u200b', '\u{1F382}\u{1F382} Party ❤️']) {
      expect(await change({ title })).toMatchObject({ previewDue: false });
    }
    expect(await findPreview(db, event.publicId)).toEqual(before);
    expect(await change({ title: 'Party ©' })).toMatchObject({ previewDue: true });
  });

  test('the form of the host says the same', async () => {
    await make();
    const { title, hostName } = eventValues(event);
    const input = { title, hostName, startsAt: event.startsAt, timezone: event.timezone };
    const { publicId } = event;
    const send = (values: object) =>
      changeAsHost(
        ...([db, publicId, right.token, { ...input, ...values } as never] as const),
        ...(['published', 30] as const)
      );
    expect(await send({})).toMatchObject({ previewDue: false });
    expect(await send({ title: 'Other' })).toMatchObject({ previewDue: true });
  });

  test('the same form once more changes nothing, but makes up for a missing one', async () => {
    await pool.query("update event set rsvp_date = '2099-06-12', silence_means = 'no'");
    const { event: state } = await statesOf(db, event.publicId);
    // Like a form, it contains only what the host can enter.
    const later = {
      ...event,
      ...{ startsAt: new Date('2099-06-19T16:00:00Z'), detailsChangedAt: undefined }
    };
    const send = (rsvpDate: string) =>
      changeHostedEvent(
        ...([db, event.publicId, right.token] as const),
        { ...later, rsvpDate, silenceMeans: 'no' },
        ...(['published', state, 30] as const)
      );
    const { previewDue, ...first } = (await send('2099-06-12')) as Changed;
    expect(previewDue).toBe(true);
    expect(first.rsvpDate).toBe('2099-06-19');
    expect(await send('2099-06-19')).toEqual({ ...first, previewDue: true });
    await make();
    expect(await send('2099-06-19')).toEqual({ ...first, previewDue: false });
    expect(await send('2099-06-10')).toBe('outdated');
  });

  test('the own picture of the host changes it, its description does not', async () => {
    const { fileName } = await make();
    expect(await addPicture()).toMatchObject({ previewDue: true });
    expect(await list()).toEqual([fileName]);
    const { id = '' } = (await findOwnPicture(db, event.id)) ?? {};
    expect(await source()).toMatchObject({ focus: 'center' });
    await make();
    expect(await changePicture(db, right, id, { alt: 'Cake', focus: 'center' })).toMatchObject({
      previewDue: false
    });
    expect(await findPreview(db, event.publicId)).toBeDefined();
    expect(await changePicture(db, right, id, { alt: 'Cake', focus: 'top' })).toMatchObject({
      previewDue: true
    });
    expect(await source()).toMatchObject({ focus: 'top' });
    await make();
    expect(await removePicture(db, right, crypto.randomUUID())).not.toMatchObject({
      previewDue: true
    });
    expect(await findPreview(db, event.publicId)).toBeDefined();
    expect(await removePicture(db, right, id)).toMatchObject({ previewDue: true });
    expect(await findPreview(db, event.publicId)).toBeUndefined();
    expect(await source()).toMatchObject({ storageKey: null });
  });

  test('one that was made for an older state is not stored', async () => {
    const old = await source();
    await change({ title: 'Other' });
    expect((await make(old)).stored).toBe('changed');
    const withoutPicture = await source();
    await addPicture();
    expect((await make(withoutPicture)).stored).toBe('changed');
    expect(await findPreview(db, event.publicId)).toBeUndefined();
    expect((await make()).stored).toBe('stored');
  });

  test('of several at the same moment, one is stored', async () => {
    const of = await source();
    const made = await Promise.all([make(of), make(of), make(of)]);
    expect(made.map(({ stored }) => stored).sort()).toEqual(['changed', 'changed', 'stored']);
    expect((await pool.query('select 1 from asset')).rows).toHaveLength(1);
  });

  test('one whose file is already being deleted is not stored', async () => {
    const storageKey = newStorageKey();
    const fileName = previewNameOf(storageKey);
    expect(await storePreview(db, event.id, await source(), { storageKey, fileName })).toBe(
      'changed'
    );
    expect(await findPreview(db, event.publicId)).toBeUndefined();
  });

  test('an event that is deleted takes it along', async () => {
    const of = await source();
    const { fileName } = await make();
    await pool.query('delete from event');
    expect(await list()).toEqual([fileName]);
    expect((await make(of)).stored).toBe('changed');
  });

  test('a cancelled or past event keeps it', async () => {
    await make();
    const before = await findPreview(db, event.publicId);
    await change({ status: 'cancelled' });
    await pool.query('update event set starts_at = $1', [inDays(-1)]);
    expect(await findPreview(db, event.publicId)).toEqual(before);
  });
});
