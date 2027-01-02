import { rmSync } from 'node:fs';
import path from 'node:path';
import { getColumns } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { copyEvent, COPYING, findCopy } from '#lib/server/db/copies.ts';
import { createEventWithHostLink } from '#lib/server/db/host-links.ts';
import { migrateDatabase } from '#lib/server/db/migrate.ts';
import { announceFiles, findOwnPicture, storePicture } from '#lib/server/db/pictures.ts';
import * as schema from '#lib/server/db/schema.ts';
import { fileNamesOf, newStorageKey } from '#lib/server/picture-files.ts';
import { hashToken, newToken } from '#lib/server/token.ts';
import { assignmentsOf } from '../assignments.ts';
import { cookiesFor, copiesOf, startIn } from '../copies.ts';
import { expectedOf } from '../expected.ts';
import { useFolder } from '../folder.ts';
import { answersTo, DAY, inDays, ORIGIN, useParty, type Party } from '../party.ts';
import { personalOf } from '../personal.ts';
import { photo, upload } from '../pictures.ts';
import { visibleText } from '../text.ts';
import { POSTGRES_VERSIONS, usePostgres } from './postgres.ts';

// What a host gets who makes a new draft out of an event, and what stays behind.

const LIST = 'Ada Muster + Ben Muster\nCem Beispiel + Mia Beispiel (child)\nDora Beispiel';
type Row = Record<string, unknown>;

describe.each(POSTGRES_VERSIONS)('a copy of an event on Postgres %i', (version) => {
  const folder = useFolder();
  const app = useParty(version, () => ({ DATA_DIR: folder.path, BODY_SIZE_LIMIT: '12M' }));
  const copies = copiesOf(app);
  const expected = expectedOf(app);
  const assignments = assignmentsOf(app);
  const personal = personalOf(app);

  beforeEach(async () => {
    await app.query('delete from event');
    await app.query('delete from file_deletion');
    for (const name of folder.files()) rmSync(path.join(folder.path, name));
  });

  const sendPicture = async (party: Party) => {
    const { status } = await upload(app.port(), party.address, {
      ...{ cookie: party.cookie, origin: ORIGIN, picture: await photo() },
      fields: { alt: 'Cake', focus: 'top' }
    });
    expect(status).toBe(303);
  };
  const pictureOf = async ({ id }: { id: string }) =>
    (
      await app.query<{ id: string; storage_key: string; alt: string; focus: string }>(
        "select id, storage_key, alt, focus from asset where event_id = $1 and kind = 'picture'",
        [id]
      )
    )[0];
  /** Every file belongs to an event, and none waits to be deleted. */
  const nothingLeft = async () => {
    const used = async () =>
      (await app.query<{ key: string; kind: string }>('select storage_key as key, kind from asset'))
        .flatMap(({ key, kind }) => (kind === 'picture' ? fileNamesOf(key) : [`${key}-1200.jpg`]))
        .toSorted();
    await expect.poll(async () => folder.files().join() === (await used()).join()).toBe(true);
    await expect.poll(() => app.query('select 1 from file_deletion')).toEqual([]);
  };

  /** All rows of an event, by the names of the tables in the code. */
  const rowsOf = async (party: { id: string }) => {
    const of: Record<keyof typeof COPYING, string> = {
      event: 'id = $1',
      question: 'event_id = $1',
      asset: "event_id = $1 and kind = 'picture'",
      household: 'event_id = $1',
      invitee: 'household_id in (select id from household where event_id = $1)',
      hostLink: 'event_id = $1',
      guestLink: 'event_id = $1',
      response: 'event_id = $1',
      companion: 'response_id in (select id from response where event_id = $1)',
      answer: 'event_id = $1',
      fileDeletion: '$1::uuid is null'
    };
    const entries = Object.entries(of).map(async ([name, condition]) => {
      const columns = getColumns(schema[name as keyof typeof of]) as Record<
        string,
        { name: string }
      >;
      const fields = Object.entries(columns).map(([key, it]) => `"${it.name}" as "${key}"`);
      const [table = ''] = [name.replaceAll(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)];
      const rows = await app.query<Row>(
        `select ${fields.join()} from ${table} where ${condition}`,
        [party.id]
      );
      // In the order of the list, which both events have.
      const key = ({ position, name, label }: Row) => JSON.stringify([name ?? label, position]);
      return [name, rows.toSorted((a, b) => key(a).localeCompare(key(b)))] as const;
    });
    return Object.fromEntries(await Promise.all(entries)) as Record<keyof typeof COPYING, Row[]>;
  };

  /** An event in which every column has a value of its own. */
  const fillEvent = async () => {
    const party = await app.invite(
      {
        ...{ title: 'Fest 40', hostName: 'Lena', description: 'Cake', locale: 'de-CH' },
        ...{ theme: 'briefkarte', themeVariant: 2, highlight: '40', locationName: 'Garden' },
        ...{ address: 'Street 1', timezone: 'America/New_York', endsAt: inDays(20.2) },
        ...{ maxCompanions: 4, allowMaybe: false, silenceMeans: 'no' },
        rsvpDate: inDays(10).toISOString().slice(0, 10)
      },
      [
        { label: 'How?', type: 'choice', options: ['Train', 'Car'], required: true },
        { label: 'Diet?', type: 'diet' }
      ]
    );
    await sendPicture(party);
    expect((await expected.paste(party, LIST)).status).toBe(303);
    const guest = await app.respond(party.address, {
      ...{ name: 'Secret guest', note: 'Secret note', companion_adults: '1' },
      ...{ adult_names: 'Secret companion', ...answersTo(party.questions, 'Train') }
    });
    expect(guest.status).toBe(303);
    await assignments.assign(party, guest, 'Ada Muster');
    await app.query('update household set reminded_at = now() where event_id = $1', [party.id]);
    // Over the personal link of the household, by somebody on the list. One link of each kind.
    await app.query(
      `update response set via_household_id = household_id,
         invitee_id = (select id from invitee where name = 'Ada Muster' and household_id = response.household_id)
       where id = $1`,
      [guest.id]
    );
    await app.query(
      `update companion set invitee_id = (select invitee_id from response where id = $1)
       where response_id = $1`,
      [guest.id]
    );
    await app.query(
      `insert into guest_link (event_id, household_id, token_hash, revoked_at)
       select event_id, household_id, 'hash of ' || id, now() from response where id = $1`,
      [guest.id]
    );
    await app.query(
      `insert into guest_link (event_id, response_id, token_hash)
       select event_id, id, 'other hash of ' || id from response where id = $1`,
      [guest.id]
    );
    await app.query("update host_link set label = 'Phone' where event_id = $1", [party.id]);
    const moment = new Date();
    await app.set(party, {
      ...{ responsesClosedAt: moment, detailsChangedAt: moment, rescheduledAt: moment },
      ...{
        reinstatedAt: moment,
        openReplies: false,
        cancelMessage: 'Sick',
        status: 'cancelled',
        calendarSequence: 7
      },
      previousDetails: {
        ...{ startsAt: moment.toISOString(), endsAt: null, timezone: 'UTC' },
        ...{ locationName: 'Secret place', address: null }
      }
    });
    return party;
  };

  test('has exactly what the rules say, and the event itself stays as it was', async () => {
    const party = await fillEvent();
    const before = await rowsOf(party);
    // Otherwise, this test would prove nothing about a column.
    for (const [table, rules] of Object.entries(COPYING)) {
      for (const [column, rule] of Object.entries(rules)) {
        if (table === 'fileDeletion') continue;
        const values = before[table as keyof typeof COPYING].map((row) => row[column]);
        const mayBeEmpty = column === 'revokedAt';
        const isEmpty = values.every((value) => value === null);
        if (rule === 'never' && table !== 'response' && !mayBeEmpty) {
          expect({ table, column, isEmpty }).toEqual({ table, column, isEmpty: false });
        }
      }
    }

    const { created } = await copies.copy(party, { guests: 'yes' });
    const [after, copy] = [await rowsOf(party), await rowsOf(created)];
    expect(after).toEqual(before);

    for (const table of ['event', 'question', 'asset', 'household', 'invitee'] as const) {
      expect({ table, count: copy[table].length }).toEqual({ table, count: before[table].length });
      for (const [index, row] of copy[table].entries()) {
        for (const [column, rule] of Object.entries(COPYING[table])) {
          const old = before[table][index]?.[column];
          const place = `${table}.${column}`;
          if (rule === 'copied') expect(row[column], place).toEqual(old);
          if (rule === 'never') expect(row[column], place).toBeNull();
          if (rule === 'new') expect(row[column], place).not.toEqual(old);
        }
      }
    }
    for (const table of ['guestLink', 'response', 'companion', 'answer'] as const) {
      expect(copy[table]).toEqual([]);
    }
    expect(copy.hostLink).toMatchObject([{ label: null, revokedAt: null }]);
    expect(copy.event).toMatchObject([
      { status: 'draft', calendarSequence: 0, silenceMeans: 'open', rsvpDeadline: null }
    ]);
    const [{ deleteAfter, createdAt } = {}] = copy.event as { [name: string]: Date }[];
    expect(Number(deleteAfter) - Number(createdAt)).toBe(14 * DAY);
    expect(await expected.list(created)).toEqual(await expected.list(party));
  });

  test.each([true, false])(
    'takes over whether the open invitation takes responses, but no link: %s',
    async (openReplies) => {
      const party = await expected.inviteWith(LIST);
      await personal.create(party, 'Ada Muster');
      if (!openReplies) await personal.restrict(party);
      const { answer, created } = await copies.copy(party, { guests: 'yes' });
      expect((await app.readEvent(created)).openReplies).toBe(openReplies);
      expect([await personal.validLinks(party), await personal.validLinks(created)]).toEqual([
        1, 0
      ]);

      const read = async (page: string, cookie = created.cookie, language = 'en') =>
        visibleText((await app.get(created.address + page, cookie, language)).body);
      const note = 'Nobody can respond until you create new ones';
      const first = await read('/host/edit', cookiesFor(answer, `${created.address}/host/edit`));
      expect(first.includes(note)).toBe(!openReplies);
      expect(await read('/host/edit')).not.toContain(note);
      const none = '3 households have no valid personal link';
      expect(await read('/host/personal')).toContain(none);
      expect((await read('/host/preview')).includes(none)).toBe(!openReplies);

      await app.post(`${created.address}/host/preview`, {}, created.cookie);
      expect((await app.respond(created.address)).status).toBe(openReplies ? 303 : 409);
      await personal.create(created, 'Ada Muster');
      expect(await personal.validLinks(created)).toBe(1);
    }
  );

  test('has the new start at the place of the event', async () => {
    const party = await app.invite({ timezone: 'America/New_York' });
    const fields = startIn(300, 'America/New_York');
    const { created } = await copies.copy(party, fields);
    const { startsAt } = await app.readEvent(created);
    const at = new Intl.DateTimeFormat('sv', {
      ...{ timeZone: 'America/New_York', dateStyle: 'short', timeStyle: 'short' }
    }).format(startsAt);
    expect(at).toBe(`${fields.start_date} 18:00`);
  });

  test.each([{}, { guests: 'no' }, { guests: 'x' }])(
    'has no name unless the host asks for it: %o',
    async (fields) => {
      const party = await expected.inviteWith(LIST);
      await app.respond(party.address, { name: 'Secret guest' });
      const { created } = await copies.copy(party, fields as Record<string, string>);
      expect(await expected.households(created)).toEqual([]);
    }
  );

  test('never has the name of somebody who has only responded', async () => {
    const party = await expected.inviteWith(LIST);
    await app.respond(party.address, { name: 'Secret guest' });
    await app.enter(party, { name: 'Secret friend' });
    const { created } = await copies.copy(party, { guests: 'yes' });
    expect(await expected.list(created)).toEqual(await expected.list(party));
    const everything = JSON.stringify(await rowsOf(created));
    expect(everything).toContain('Dora Beispiel');
    expect(everything).not.toContain('Secret');
    // An event without a list has nothing to take over.
    const empty = await copies.copy(await app.invite(), { guests: 'yes' });
    expect(await expected.households(empty.created)).toEqual([]);
  });

  describe('the page', () => {
    const open = async (party: Party, language = 'en') =>
      (await app.get(copies.page(party), party.cookie, language)).body;

    test('offers the names of the list with their number, and what follows from that', async () => {
      const party = await expected.inviteWith(LIST, { timezone: 'America/New_York' });
      const html = await open(party);
      const text = visibleText(html);
      expect(text).toContain('Take over 5 names');
      expect(text).toContain('kept until the new event is deleted');
      expect(text).toContain('stored for a good year longer');
      expect(text).toContain('do not come along either');
      expect(html).toMatch(/<input[^>]*name="guests"[^>]*type="checkbox"/);
      expect(html).not.toContain('checked');
      // The time is the one of the event there, and the day is for the host to choose.
      const { startsAt } = await app.readEvent(party);
      const time = new Intl.DateTimeFormat('sv', {
        ...{ timeZone: 'America/New_York', timeStyle: 'short' }
      }).format(startsAt);
      expect(html).toMatch(new RegExp(`name="start_time"[^>]*value="${time}"`));
      expect(html).not.toMatch(/name="start_date"[^>]*value=/);
      expect(text).toContain('America/New York');
      expect(visibleText(await open(party, 'de-CH'))).toContain('5 Namen übernehmen');
    });

    test('has no choice without a list', async () => {
      const html = await open(await app.invite());
      expect(html).not.toContain('name="guests"');
      expect(visibleText(html)).toContain('do not come along either');
    });

    test('keeps what the host has entered when the start is not possible', async () => {
      const party = await expected.inviteWith(LIST);
      const token = newToken();
      const fields = { ...startIn(-3), start_time: '19:15', guests: 'yes' };
      const answer = await copies.send(party, fields, { token });
      expect(answer.status).toBe(400);
      expect(answer.body).toContain('The start must be in the future');
      expect(answer.body).toMatch(new RegExp(`name="start_date"[^>]*value="${fields.start_date}"`));
      expect(answer.body).toMatch(/name="start_time"[^>]*value="19:15"/);
      expect(answer.body).toMatch(/<input[^>]*name="guests"[^>]*checked/);
      expect(answer.body.includes(`value="${token}"`)).toBe(true);
      expect(await copies.count()).toBe(1);
    });
  });

  describe('the first page of the copy', () => {
    const openAfter = async (party: Party, fields = {}, language = 'en') => {
      const { answer, created } = await copies.copy(party, fields);
      const address = `${created.address}/host/edit`;
      expect(answer.headers.location).toBe(address);
      const first = await app.get(address, cookiesFor(answer, address), language);
      const again = await app.get(address, created.cookie, language);
      return { created, first, text: visibleText(first.body), again: visibleText(again.body) };
    };

    test('is the form, which says once what to check and until when the draft exists', async () => {
      const { created, first, text, again } = await openAfter(await app.invite());
      expect(first.status).toBe(200);
      expect(first.body).toContain('name="title"');
      const { deleteAfter } = await app.readEvent(created);
      const day = new Intl.DateTimeFormat('en-GB', {
        ...{ dateStyle: 'full', timeZone: 'Europe/Zurich' }
      }).format(deleteAfter);
      expect(text).toContain('Check the title, the highlight and the description');
      expect(text).toContain(`will be deleted on ${day}`);
      expect(text).not.toContain('did not respond counted');
      expect(text).not.toContain('could not be copied');
      expect(first.headers['set-cookie']?.join()).toMatch(/host_done=;.*Max-Age=0/);
      expect(again).not.toContain('Check the title');
    });

    test('says that silence is open again, if it was a no before', async () => {
      const party = await app.invite({
        ...{ silenceMeans: 'no', rsvpDate: inDays(10).toISOString().slice(0, 10) }
      });
      const { created, text } = await openAfter(party);
      expect(text).toContain('did not respond counted as not coming');
      expect(await app.readEvent(created)).toMatchObject({ silenceMeans: 'open', rsvpDate: null });
      expect((await openAfter(party, {}, 'de-CH')).text).toContain('wieder auf «bleibt offen»');
    });
  });

  describe('the same form', () => {
    test('leads to the same copy when it arrives again, and changes nothing there', async () => {
      const party = await expected.inviteWith(LIST);
      const token = newToken();
      const first = await copies.send(party, {}, { token });
      const created = (await copies.find(token))!;
      await app.query("update event set title = 'Changed', updated_at = now() where id = $1", [
        created.id
      ]);
      const before = await rowsOf(created);
      for (const fields of [{}, { ...startIn(50), guests: 'yes' }, startIn(-50)]) {
        const again = await copies.send(party, fields, { token });
        expect(again.status).toBe(303);
        expect(again.headers.location).toBe(first.headers.location);
        // The host has been there already.
        expect(again.headers['set-cookie']?.join()).not.toContain('host_done');
      }
      expect(await rowsOf(created)).toEqual(before);
      expect(await copies.count()).toBe(2);

      await app.set(created, { status: 'published' });
      const published = await copies.send(party, {}, { token });
      expect(published.headers.location).toBe(`${created.address}/host`);
    });

    test('creates one copy when it arrives several times at once', async () => {
      const party = await expected.inviteWith(LIST, {
        ...{ silenceMeans: 'no', rsvpDate: inDays(10).toISOString().slice(0, 10) }
      });
      await sendPicture(party);
      const token = newToken();
      const answers = await Promise.all(
        Array.from({ length: 6 }, () => copies.send(party, { guests: 'yes' }, { token }))
      );
      const created = (await copies.find(token))!;
      for (const { status, headers } of answers) {
        expect({ status, location: headers.location }).toEqual({
          ...{ status: 303, location: `${created.address}/host/edit` }
        });
        // Whichever answer the browser shows, it has all there is to say.
        expect(headers['set-cookie']?.join()).toContain('host_done=copied.silence;');
      }
      expect(await copies.count()).toBe(2);
      expect(await expected.list(created)).toHaveLength(3);
      expect(await pictureOf(created)).toBeDefined();
      await nothingLeft();
    });
  });

  test('at most four pictures are copied at once, and every file has its event afterwards', async () => {
    const party = await expected.inviteWith(LIST);
    await sendPicture(party);
    const own = folder.files();
    /** The files of one picture. */
    const WIDTHS = 2;
    const other = await app.connect();
    try {
      // Nobody can finish before this ends.
      await other.query('begin');
      await other.query('select 1 from event where id = $1 for update', [party.id]);
      const tokens = Array.from({ length: 5 }, () => newToken());
      // The last form arrives twice.
      const sent = [...tokens, tokens[4]!].map((token) => copies.send(party, {}, { token }));
      await expect.poll(() => folder.files().length).toBe(own.length + 4 * WIDTHS);
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(folder.files()).toHaveLength(own.length + 4 * WIDTHS);
      await other.query('commit');
      const answers = await Promise.all(sent);
      expect(answers.map(({ status }) => status)).toEqual(answers.map(() => 303));
      expect(answers[5]?.headers.location).toBe(answers[4]?.headers.location);
      for (const token of tokens) {
        expect(await pictureOf((await copies.find(token))!)).toBeDefined();
      }
      expect(await copies.count()).toBe(1 + 5);
      await nothingLeft();
    } finally {
      await other.query('rollback');
      other.release();
    }
  });

  describe('the picture', () => {
    const show = async (party: Party, width: number) => {
      const picture = await pictureOf(party);
      return app.get(`${party.address}/image/${picture?.id}/${width}`, party.cookie);
    };

    test.each(['old', 'new'] as const)('stays when the %s event is deleted', async (deleted) => {
      const party = await app.invite();
      await sendPicture(party);
      const original = (await show(party, 800)).bytes;
      const { created } = await copies.copy(party);
      const [old, own] = [await pictureOf(party), await pictureOf(created)];
      expect(own).toMatchObject({ alt: 'Cake', focus: 'top' });
      expect(own?.storage_key).not.toBe(old?.storage_key);

      const [gone, kept] = deleted === 'old' ? [party, created] : [created, party];
      expect((await app.post(`${gone.address}/host/delete`, {}, gone.cookie)).status).toBe(303);
      await nothingLeft();
      expect((await show(gone, 800)).status).toBe(404);
      for (const width of [800, 1600]) expect((await show(kept, width)).status).toBe(200);
      expect((await show(kept, 800)).bytes.equals(original)).toBe(true);
      expect((await app.get(`${kept.address}/host`, kept.cookie)).status).not.toBe(404);
      if (kept !== created) return;
      const published = await app.post(`${kept.address}/host/preview`, {}, kept.cookie);
      expect(published.headers.location).toBe(`${kept.address}/host`);
      expect((await app.get(kept.address)).body).toContain(`/image/${own?.id}/800`);
      expect((await app.respond(kept.address)).status).toBe(303);
    });

    test.each([800, 1600])(
      'is left out when its file with %i pixels is missing, and the page says so',
      async (width) => {
        const party = await expected.inviteWith(LIST);
        await sendPicture(party);
        const { storage_key: key } = (await pictureOf(party))!;
        const [large = '', small = ''] = fileNamesOf(key);
        const missing = width === 800 ? small : large;
        rmSync(path.join(folder.path, missing));
        const before = folder.files();

        const { answer, created } = await copies.copy(party, { guests: 'yes' });
        expect(answer.status).toBe(303);
        expect(await pictureOf(created)).toBeUndefined();
        expect(await expected.list(created)).toHaveLength(3);
        const address = `${created.address}/host/edit`;
        const { body } = await app.get(address, cookiesFor(answer, address));
        expect(visibleText(body)).toContain('The picture could not be copied. Upload it again.');
        await expect.poll(() => folder.files()).toEqual(before);
        await expect.poll(() => app.query('select 1 from file_deletion')).toEqual([]);
        expect(app.output()).not.toContain(key);
        // Nothing is wrong with the folder.
        expect(app.output()).not.toContain('Pictures cannot be stored');
      }
    );

    test('leaves no file behind when the event is deleted at the same time', async () => {
      for (let time = 0; time < 5; time++) {
        const party = await app.invite();
        await sendPicture(party);
        const token = newToken();
        const [sent] = await Promise.all([
          copies.send(party, {}, { token }),
          app.post(`${party.address}/host/delete`, {}, party.cookie)
        ]);
        const created = await copies.find(token);
        expect(sent.status).toBe(created ? 303 : 404);
      }
      await nothingLeft();
    });
  });

  test('a draft cannot be copied, with or without the page', async () => {
    const draft = await app.invite({ status: 'draft' });
    const answers = [await app.get(copies.page(draft), draft.cookie), await copies.send(draft)];
    for (const { status, headers } of answers) {
      expect(status).toBe(303);
      expect(headers.location).toBe(`${draft.address}/host/preview`);
    }
    expect(await copies.count()).toBe(1);
  });

  describe('after the start, the page of the host', () => {
    const open = async (party: Party, language = 'en') =>
      (await app.get(`${party.address}/host`, party.cookie, language)).body;

    test('names both ways and the day of the deletion', async () => {
      const party = await expected.inviteWith(LIST);
      const before = await open(party);
      expect(before).toContain('/host/copy"');
      expect(visibleText(before)).not.toContain('Celebrating again?');

      await app.set(party, { startsAt: inDays(-1), deleteAfter: new Date('2099-07-01T10:00:00Z') });
      const html = await open(party);
      const text = visibleText(html);
      expect(text).toContain('as a template until Wednesday, 1 July 2099');
      expect(text).toContain('download the list of expected guests');
      expect(html.match(/\/host\/copy"/g)).toHaveLength(1);
      expect(html).toContain('/host/expected/export"');
      expect(visibleText(await open(party, 'de-CH'))).toContain('Bis Mittwoch, 1. Juli 2099');
      // The same once it is cancelled.
      await app.set(party, { status: 'cancelled' });
      expect(visibleText(await open(party))).toContain('Celebrating again?');
    });

    test('names only the first way without a list', async () => {
      const party = await app.invite({ startsAt: inDays(-1) });
      const html = await open(party);
      expect(visibleText(html)).toContain('Celebrating again?');
      expect(html).not.toContain('/host/expected/export"');
    });

    test('says nothing about it before the date of a cancelled event', async () => {
      const html = await open(await app.invite({ status: 'cancelled' }));
      expect(visibleText(html)).not.toContain('Celebrating again?');
      expect(html).toContain('/host/copy"');
    });
  });
});

describe.each(POSTGRES_VERSIONS)('copying itself on Postgres %i', (version) => {
  const postgres = usePostgres(version);
  let pool: Pool;
  let db: NodePgDatabase;
  let right: Parameters<typeof storePicture>[1];
  let eventId: string;

  beforeAll(async () => {
    const url = await postgres.createDatabase();
    await migrateDatabase(url);
    pool = new Pool({ connectionString: url });
    db = drizzle({ client: pool });
  });
  afterAll(() => pool.end());
  beforeEach(async () => {
    const token = newToken();
    const created = await createEventWithHostLink(
      db,
      {
        ...{ title: 'Party', theme: 'plakat', locale: 'de', hostName: 'Kim', status: 'published' },
        ...{ startsAt: inDays(7), timezone: 'Europe/Zurich' }
      },
      token,
      30
    );
    if (!created) throw new Error('The event was not created');
    eventId = created.id;
    right = { publicId: created.publicId, token, retentionDays: 30 };
  });

  const input = () => ({ token: newToken(), startsAt: inDays(300), withGuests: false });

  const withoutPicture = { of: undefined, canRetry: false };
  const count = async () =>
    (await pool.query<{ count: number }>('select count(*)::int as count from event')).rows[0]
      ?.count;

  describe('decides by the event as it is at that moment', () => {
    const revoke = 'update host_link set revoked_at = now() where event_id = $1';
    const end = "update event set delete_after = now() - interval '1 second' where id = $1";
    const unpublish = "update event set status = 'draft' where id = $1";
    const CHANGES = [
      ['a link that is revoked', revoke, undefined],
      ['an event that is due', end, undefined],
      ['a draft', unpublish, 'closed']
    ] as const;

    test.each(CHANGES)('%s creates nothing', async (_, change, result) => {
      await pool.query(change, [eventId]);
      const before = await count();
      const form = input();
      expect(await copyEvent(db, right, form, withoutPicture)).toBe(result);
      expect(await findCopy(db, form.token)).toBeUndefined();
      expect(await count()).toBe(before);
    });

    test('the address of another event creates nothing', async () => {
      const values = { title: 'Other', theme: 'plakat', locale: 'de', hostName: 'Lena' } as const;
      const start = {
        startsAt: inDays(7),
        timezone: 'Europe/Zurich',
        status: 'published'
      } as const;
      const other = await createEventWithHostLink(db, { ...values, ...start }, newToken(), 30);
      const before = await count();
      for (const publicId of [other!.publicId, 'unknown']) {
        const foreign = { ...right, publicId };
        expect(await copyEvent(db, foreign, input(), withoutPicture)).toBeUndefined();
      }
      expect(await count()).toBe(before);
    });

    /** Copies while somebody else holds the event, who then makes these changes. */
    const copyAfter = async (changes: string[], form: ReturnType<typeof input>) => {
      const client = await pool.connect();
      try {
        await client.query('begin');
        await client.query('select 1 from event where id = $1 for update', [eventId]);
        let isDone = false;
        const copying = copyEvent(db, right, form, withoutPicture).finally(() => (isDone = true));
        const waiting = async () =>
          isDone ||
          (
            await pool.query(
              `select 1 from pg_stat_activity
               where wait_event_type = 'Lock' and datname = current_database()`
            )
          ).rows.length > 0;
        await expect.poll(waiting).toBe(true);
        // Everything happens while it waits.
        expect(isDone).toBe(false);
        for (const change of changes) await client.query(change, [eventId]);
        await client.query('commit');
        return await copying;
      } finally {
        await client.query('rollback');
        client.release();
      }
    };

    test.each(CHANGES)('%s while the copy waits creates nothing', async (_, change, result) => {
      const before = await count();
      const form = input();
      expect(await copyAfter([change], form)).toBe(result);
      expect(await findCopy(db, form.token)).toBeUndefined();
      expect(await count()).toBe(before);
    });

    test('a change that the copy waits for is part of it as a whole', async () => {
      const form = { ...input(), withGuests: true };
      const changes = [
        "update event set title = 'Changed' where id = $1",
        "insert into question (event_id, label, type, position) values ($1, 'New?', 'text', 1)",
        `with added as (insert into household (event_id, position) values ($1, 1) returning id)
         insert into invitee (household_id, name, position) select id, 'Ada', 1 from added`
      ];
      expect(await copyAfter(changes, form)).toEqual({ usesFiles: false });
      const { rows } = await pool.query(
        `select title, question.label, name from host_link
         join event on event.id = event_id
         left join question on question.event_id = event.id
         left join household on household.event_id = event.id
         left join invitee on household_id = household.id
         where token_hash = $1`,
        [hashToken(form.token)]
      );
      expect(rows).toEqual([{ title: 'Changed', label: 'New?', name: 'Ada' }]);
    });
  });

  test('a household without people comes along as it is', async () => {
    await pool.query('insert into household (event_id, position) values ($1, 1)', [eventId]);
    const form = { ...input(), withGuests: true };
    expect(await copyEvent(db, right, form, withoutPicture)).toEqual({ usesFiles: false });
    const { rows } = await pool.query(
      `select position from household join host_link using (event_id) where token_hash = $1`,
      [hashToken(form.token)]
    );
    expect(rows).toEqual([{ position: 1 }]);
  });

  const announce = async () => {
    const storageKey = newStorageKey();
    const fileNames = fileNamesOf(storageKey);
    await announceFiles(db, fileNames);
    return { storageKey, fileNames };
  };
  const store = async () => {
    const files = await announce();
    await storePicture(db, right, { ...files, alt: null, focus: 'center' });
    return files.storageKey;
  };
  test('the picture is never another one than the event has now', async () => {
    const old = await store();
    const current = await store();
    for (const of of [old, undefined]) {
      const files = of && (await announce());
      const picture = { of, ...(files && { files }) };
      const first = input();
      // First, the new one has to be copied.
      expect(await copyEvent(db, right, first, { ...picture, canRetry: true })).toBe('replaced');
      expect(await findCopy(db, first.token)).toBeUndefined();
      // After too many attempts, there is none, and the page says so.
      expect(await copyEvent(db, right, first, { ...picture, canRetry: false })).toEqual({
        usesFiles: false
      });
      expect(await findCopy(db, first.token)).toMatchObject({ pictures: 0, isUntouched: true });
    }
    const files = await announce();
    const last = input();
    expect(await copyEvent(db, right, last, { of: current, files, canRetry: false })).toEqual({
      usesFiles: true
    });
    expect(await findCopy(db, last.token)).toMatchObject({ pictures: 1 });
  });

  test('the picture is none when the event has lost its own, or the files are already being deleted', async () => {
    const of = await store();
    const late = await announce();
    await pool.query(
      "update file_deletion set not_before = now() - interval '1 second' where file_name = $1",
      [late.fileNames[1]]
    );
    const first = input();
    expect(await copyEvent(db, right, first, { of, files: late, canRetry: true })).toEqual({
      usesFiles: false
    });
    // Both are still on the list of files that must go.
    const waiting = await pool.query('select 1 from file_deletion where file_name = any($1)', [
      late.fileNames
    ]);
    expect(waiting.rows).toHaveLength(2);

    await pool.query('delete from asset where event_id = $1', [eventId]);
    expect(await findOwnPicture(db, eventId)).toBeUndefined();
    const files = await announce();
    const second = input();
    expect(await copyEvent(db, right, second, { of, files, canRetry: true })).toEqual({
      usesFiles: false
    });
    expect(await findCopy(db, second.token)).toMatchObject({ pictures: 0 });
  });
});
