import { randomUUID } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { describe, expect, test } from 'vitest';
import type { event } from '#lib/server/db/schema.ts';
import { stateOf } from '#lib/server/response-state.ts';
import { answersTo, inDays, useParty, type Guest, type Party } from '../party.ts';
import { POSTGRES_VERSIONS } from './postgres.ts';

// What a host does with the responses of guests. Every form is sent without its page.

type Fields = Record<string, string>;
const HOUR = 60 * 60 * 1000;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR);

/** The answers of the server: stored, wrong, or not possible as it is now. */
const [OK, WRONG, REFUSED] = [303, 400, 409];

const STATES: [string, Partial<typeof event.$inferInsert>, number][] = [
  ['open', {}, OK],
  ['closed', { responsesClosedAt: hoursAgo(1) }, OK],
  ['after the start', { startsAt: hoursAgo(1) }, OK],
  ['with everything switched off', { maxCompanions: 0, allowMaybe: false }, OK],
  ['cancelled', { status: 'cancelled' }, REFUSED],
  ['cancelled after the start', { status: 'cancelled', startsAt: hoursAgo(1) }, REFUSED]
];

describe.each(POSTGRES_VERSIONS)('the guest list on Postgres %i', (version) => {
  const app = useParty(version);

  const stored = async ({ id }: { id: string }) =>
    app.query<{ id: string; guest_name: string; added_by_host: boolean; no_link: boolean }>(
      `select id, guest_name, added_by_host, edit_token_hash is null as no_link
       from response where event_id = $1 order by guest_name`,
      [id]
    );
  const only = async (party: Party) => {
    const all = await stored(party);
    expect(all).toHaveLength(1);
    return all[0] ?? { id: '' };
  };
  const list = async (party: Party, query = '') => {
    const { status, body } = await app.get(`${party.address}/host/guests${query}`, party.cookie);
    expect(status).toBe(200);
    return body;
  };
  const file = async (party: Party) => {
    const { body } = await app.get(`${party.address}/host/guests/export`, party.cookie);
    return parse<Fields>(body, { bom: true, columns: true, record_delimiter: '\r\n' });
  };
  /** The form of a guest, as opened when the response was like this. */
  const changeFrom = (guest: Guest, state: string, fields: Fields) =>
    app.change(guest, { state, ...fields });
  const stateNow = async (guest: { id: string }) => {
    const now = await app.read(guest);
    if (!now) throw new Error('The response is missing');
    return stateOf(now);
  };

  describe.each(STATES)('of an event that is %s', (_, changes, expected) => {
    test('takes entries and corrections, and lets the host remove', async () => {
      const party = await app.invite();
      const guests = [await app.respond(party.address), await app.respond(party.address)];
      await app.set(party, changes);
      const answers = [];
      const many = { companion_adults: '4', companion_children: '6' };
      for (const fields of [{ status: 'yes', ...many }, { status: 'maybe' }, { status: 'no' }]) {
        answers.push((await app.enter(party, fields)).status);
        for (const guest of guests) {
          const before = await app.read(guest);
          const { status } = await app.correct(party, guest, fields);
          answers.push(status);
          const after = await app.read(guest);
          if (status === OK) expect(after?.status).toBe(fields.status);
          else expect(after).toEqual(before);
        }
      }
      expect(answers).toEqual(answers.map(() => expected));
      expect(await stored(party)).toHaveLength(expected === OK ? 5 : 2);
      for (const guest of guests) {
        expect((await app.takeOut(party, guest)).status).toBe(OK);
        expect(await app.read(guest)).toBeUndefined();
      }
    });
  });

  test('of a draft does not exist yet', async () => {
    const party = await app.invite({ status: 'draft' });
    for (const answer of [
      ...['', '/new', '/answers', '/export'].map((page) =>
        app.get(`${party.address}/host/guests${page}`, party.cookie)
      ),
      app.enter(party)
    ]) {
      const { status, headers } = await answer;
      expect(status).toBe(303);
      expect(headers.location).toBe(`${party.address}/host/preview`);
    }
    expect(await stored(party)).toEqual([]);
  });

  describe('an entry of the host', () => {
    test('ignores the limits for guests, but not the one for everybody', async () => {
      const party = await app.invite({ maxCompanions: 0, allowMaybe: false }, [
        { label: 'How?', required: true }
      ]);
      const companions = { companion_adults: '8', companion_children: '2' };
      expect((await app.enter(party, { status: 'maybe', ...companions })).status).toBe(OK);
      expect(await app.read(await only(party))).toMatchObject({
        ...{ status: 'maybe', companionAdults: 8, companionChildren: 2, answers: {} }
      });
      const wrong: Fields[] = [
        { companion_adults: '11' },
        { companion_adults: '8', companion_children: '3' },
        { name: '' },
        { name: 'x'.repeat(81) },
        { status: 'perhaps' },
        { age: '' }
      ];
      for (const fields of wrong) {
        expect((await app.enter(party, fields)).status).toBe(WRONG);
      }
      expect(await stored(party)).toHaveLength(1);
      // Nobody has asked the guest, so nothing is missing.
      expect((await app.enter(party)).status).toBe(OK);
      expect(await list(party)).not.toContain('not answered');
    });

    test('exists once for each form, however often it arrives', async () => {
      const party = await app.invite();
      const key = randomUUID();
      const fields = { companion_adults: '1', adult_names: 'Bob' };
      const answers = await Promise.all(
        Array.from({ length: 5 }, () => app.enter(party, fields, { key }))
      );
      for (const { status, headers } of answers) {
        expect(status).toBe(OK);
        expect(headers.location).toBe(`${party.address}/host/guests`);
      }
      expect((await app.enter(party, fields, { key })).status).toBe(OK);
      const entry = await only(party);
      const before = await app.read(entry);
      expect(before).toMatchObject({ companionAdults: 1, adultNames: ['Bob'] });

      // The same form with another content says so, and changes nothing.
      const other = await app.enter(party, { ...fields, name: 'Other name' }, { key });
      expect(other.status).toBe(REFUSED);
      expect(other.body).toContain('You have already added somebody with this form');
      expect(other.body).toContain('Other name');
      expect(other.body.includes(key)).toBe(false);
      expect(await app.read(await only(party))).toEqual(before);

      // The same key in another event is another form.
      const elsewhere = await app.invite();
      expect((await app.enter(elsewhere, fields, { key })).status).toBe(OK);
      expect(await stored(elsewhere)).toHaveLength(1);
    });

    test('has no link, whatever somebody sends', async () => {
      const party = await app.invite();
      await app.enter(party, { name: 'Rosa without a link' });
      const [entry] = await stored(party);
      expect(entry).toMatchObject({ added_by_host: true, no_link: true });
      const { id } = entry ?? { id: '' };
      const tokens = ['', 'null', 'undefined', '0', id, ' ', '\\x', 'x'.repeat(43)];
      for (const token of tokens) {
        const cookie = `response_token=${token}`;
        for (const [index, answer] of [
          await app.get(`${party.address}/reply`, cookie),
          await app.get(`${party.address}/reply/delete`, cookie),
          await app.get(`/r/${encodeURIComponent(token)}`),
          await app.post(`${party.address}/reply`, { id, name: 'X', status: 'no' }, cookie)
        ].entries()) {
          expect({ token, index, status: answer.status }).toMatchObject({ status: 404 });
          expect(answer.body.includes('Rosa')).toBe(false);
        }
        await app.post(`${party.address}/reply/delete`, { id }, cookie);
        expect(await app.read({ id })).toMatchObject({ guestName: 'Rosa without a link' });
      }
    });

    test('is never late', async () => {
      const party = await app.invite({ rsvpDate: '2026-01-01' });
      await app.set(party, { rsvpDeadline: hoursAgo(1) });
      await app.enter(party);
      expect(await list(party)).not.toContain('(after the deadline)');
      expect((await file(party))[0]).toMatchObject({
        ...{ 'After the deadline': '', 'Added by you': 'Yes' }
      });
      await app.respond(party.address);
      expect(await list(party)).toContain('(after the deadline)');
    });

    test('counts for the limit of 500, also when guests respond at the same moment', async () => {
      const party = await app.invite();
      await app.query(
        `insert into response (event_id, guest_name, status, edit_token_hash)
         select $1::uuid, 'Guest', 'yes', $1::text || '-' || n from generate_series(1, 497) n`,
        [party.id]
      );
      const answers = await Promise.all(
        [0, 1, 2].flatMap((n) => [
          app.enter(party, { name: `Entry ${n}` }),
          app.respond(party.address)
        ])
      );
      const statuses = answers.map(({ status }) => status).sort();
      expect(statuses).toEqual([OK, OK, OK, REFUSED, REFUSED, REFUSED]);
      expect(await stored(party)).toHaveLength(500);
      const full = await app.enter(party);
      expect(full.status).toBe(REFUSED);
      expect(full.body).toContain('maximum of 500 responses');
    });
  });

  describe('a correction of the host', () => {
    test('makes nobody late, and only touches the reply and the companions', async () => {
      const party = await app.invite({ rsvpDate: '2026-01-01' }, [{ label: 'How?' }]);
      const answers = answersTo(party.questions, 'By train');
      const guest = await app.respond(party.address, { note: 'My note', ...answers });
      await app.query("update response set guest_status_at = now() - interval '2 hours'");
      await app.set(party, { rsvpDeadline: hoursAgo(1) });
      const before = await app.read(guest);
      const fields = {
        ...{ status: 'maybe', companion_children: '1', child_names: 'Lea' },
        ...{ name: 'Other', note: 'Other', age: 'child' },
        ...answersTo(party.questions, 'Other')
      };
      expect((await app.correct(party, guest, fields)).status).toBe(OK);
      const changed = { status: 'maybe', companionChildren: 1, childNames: ['Lea'] };
      expect(await app.read(guest)).toEqual({ ...before, ...changed });
      expect(await list(party)).not.toContain('(after the deadline)');
      expect((await file(party))[0]).toMatchObject({ 'After the deadline': '' });

      // The guest sees who it was, and can take it back.
      const page = await app.get(`${party.address}/reply`, guest.cookie);
      expect(page.body).toContain('Last changed by the host.');
      const sent = { status: 'yes', note: 'My note', ...answers };
      expect((await changeFrom(guest, await stateNow(guest), sent)).status).toBe(OK);
      expect(await app.read(guest)).toMatchObject({ status: 'yes', companionChildren: 0 });
      const later = await app.get(`${party.address}/reply`, guest.cookie);
      expect(later.body).not.toContain('Last changed by the host.');
      // Now the guest has decided after the deadline.
      expect(await list(party)).toContain('(after the deadline)');
    });

    test('to «No» deletes companions and answers, and back to «Yes» shows what is missing', async () => {
      const party = await app.invite({}, [{ label: 'How?', required: true }]);
      const guest = await app.respond(party.address, {
        ...{ companion_adults: '2', adult_names: 'Bob', note: 'My note' },
        ...answersTo(party.questions, 'By train')
      });
      const opened = await app.get(
        `${party.address}/host/guests/change?id=${guest.id}`,
        party.cookie
      );
      expect(opened.body).toContain('you delete the companions and the answers to questions');
      expect(
        (await app.correct(party, guest, { status: 'no', companion_adults: '2' })).status
      ).toBe(OK);
      const nobody = { companionAdults: 0, companionChildren: 0, adultNames: [], childNames: [] };
      expect(await app.read(guest)).toMatchObject({
        ...{ ...nobody, status: 'no', note: 'My note', answers: {} }
      });
      expect(await app.query('select 1 from answer where response_id = $1', [guest.id])).toEqual(
        []
      );
      expect(await list(party)).not.toContain('not answered');
      expect((await app.correct(party, guest)).status).toBe(OK);
      expect(await list(party)).toContain('1 required question not answered');
    });

    test('above the limits stays when the guest changes something else', async () => {
      const party = await app.invite({ maxCompanions: 1 }, [{ label: 'How?' }]);
      const answers = answersTo(party.questions, 'By train');
      const guest = await app.respond(party.address, answers);
      await app.set(party, { allowMaybe: false });
      const five = { companion_adults: '4', companion_children: '1', adult_names: 'Bob' };
      expect((await app.correct(party, guest, { status: 'maybe', ...five })).status).toBe(OK);
      const change = async (fields: Fields) =>
        (await changeFrom(guest, await stateNow(guest), fields)).status;
      const kept = { ...five, status: 'maybe', note: 'New note', ...answers };
      expect(await change(kept)).toBe(OK);
      const expected = {
        ...{ status: 'maybe', note: 'New note', companionAdults: 4, companionChildren: 1 },
        ...{ adultNames: ['Bob'], answers: { [String(party.questions[0]?.id)]: 'By train' } }
      };
      expect(await app.read(guest)).toMatchObject(expected);
      // More than that is as little possible as before.
      expect(await change({ ...kept, companion_adults: '5' })).toBe(WRONG);
      expect(await app.read(guest)).toMatchObject(expected);
      expect(await change({ ...kept, companion_adults: '2' })).toBe(OK);
      expect(await change(kept)).toBe(WRONG);
      expect(await change({ status: 'yes' })).toBe(OK);
      expect(await change({ status: 'maybe' })).toBe(WRONG);
    });
  });

  describe('nobody overwrites what somebody else has changed', () => {
    test('the host sees the change of the guest first', async () => {
      const party = await app.invite();
      const guest = await app.respond(party.address);
      const state = await stateNow(guest);
      const news = { note: 'We come by train', companion_adults: '2' };
      expect((await app.change(guest, news)).status).toBe(OK);
      const before = await app.read(guest);
      const fields = { status: 'maybe', companion_children: '1', child_names: 'Lea' };
      for (const old of [state, '', 'x', 'x'.repeat(5000)]) {
        const answer = await app.correct(party, guest, fields, { state: old });
        expect(answer.status).toBe(REFUSED);
        expect(answer.body).toContain('has changed in the meantime');
        expect(answer.body).toContain('We come by train');
        // Contains the state of now, and what the host has entered.
        expect(answer.body.includes(await stateNow(guest))).toBe(true);
        expect(answer.body).toContain('Lea');
        expect(await app.read(guest)).toEqual(before);
      }
      expect((await app.correct(party, guest, fields)).status).toBe(OK);
      expect(await app.read(guest)).toMatchObject({ status: 'maybe', childNames: ['Lea'] });
    });

    test('the guest sees the correction of the host first', async () => {
      const party = await app.invite();
      const guest = await app.respond(party.address);
      const state = await stateNow(guest);
      const correction = { companion_adults: '1', adult_names: 'Bob' };
      expect((await app.correct(party, guest, correction)).status).toBe(OK);
      const before = await app.read(guest);
      const fields = { note: 'Kept note', companion_children: '1' };
      // A page from before the guest list has sent no state at all.
      for (const old of [state, '']) {
        const answer = await changeFrom(guest, old, fields);
        expect(answer.status).toBe(REFUSED);
        expect(answer.body).toContain('has changed in the meantime');
        expect(answer.body).toContain('Last changed by the host.');
        expect(answer.body).toContain('Bob');
        expect(answer.body).toContain('Kept note');
        expect(await app.read(guest)).toEqual(before);
      }
      expect((await changeFrom(guest, await stateNow(guest), fields)).status).toBe(OK);
      expect(await app.read(guest)).toMatchObject({ companionAdults: 0, companionChildren: 1 });
    });

    test('when both send at the same moment, exactly one of them is asked again', async () => {
      for (let times = 0; times < 6; times++) {
        const party = await app.invite();
        const guest = await app.respond(party.address);
        const state = await stateNow(guest);
        const [byHost, byGuest] = await Promise.all([
          app.correct(party, guest, { status: 'maybe', companion_adults: '1' }, { state }),
          changeFrom(guest, state, { note: 'From the guest', companion_children: '2' })
        ]);
        expect([byHost.status, byGuest.status].sort()).toEqual([OK, REFUSED]);
        expect(await app.read(guest)).toMatchObject(
          byHost.status === OK
            ? { status: 'maybe', companionAdults: 1, companionChildren: 0, note: null }
            : { status: 'yes', companionAdults: 0, companionChildren: 2, note: 'From the guest' }
        );
      }
    });

    test('two devices of one guest, and two of the host', async () => {
      const party = await app.invite();
      const guest = await app.respond(party.address);
      const state = await stateNow(guest);
      const own = await Promise.all(
        ['One', 'Two'].map((note) => changeFrom(guest, state, { note }))
      );
      expect(own.map(({ status }) => status).sort()).toEqual([OK, REFUSED]);
      const next = await stateNow(guest);
      const hosts = await Promise.all(
        ['1', '2'].map((count) =>
          app.correct(party, guest, { companion_adults: count }, { state: next })
        )
      );
      expect(hosts.map(({ status }) => status).sort()).toEqual([OK, REFUSED]);
      // The same form twice is no conflict.
      const last = await stateNow(guest);
      const twice = await Promise.all(
        [1, 2].map(() => app.correct(party, guest, { companion_children: '1' }, { state: last }))
      );
      expect(twice.map(({ status }) => status)).toEqual([OK, OK]);
    });
  });

  describe('removing', () => {
    test('asks first, and leaves nothing', async () => {
      const party = await app.invite({}, [{ label: 'How?' }]);
      const guest = await app.respond(party.address, {
        ...{ companion_adults: '1', ...answersTo(party.questions, 'By train') }
      });
      const page = `${party.address}/host/guests/remove?id=${guest.id}`;
      const asked = await app.get(page, party.cookie);
      expect(asked.status).toBe(200);
      expect(asked.body).toContain('Mia');
      expect(await app.read(guest)).toBeDefined();
      const twice = await Promise.all([app.takeOut(party, guest), app.takeOut(party, guest)]);
      for (const { status, headers } of [...twice, await app.takeOut(party, guest)]) {
        expect(status).toBe(OK);
        expect(headers.location).toBe(`${party.address}/host/guests`);
      }
      for (const table of ['response', 'answer']) {
        const left = await app.query(`select 1 from ${table} where event_id = $1`, [party.id]);
        expect(left).toEqual([]);
      }

      // For the guest, it is the same as after deleting the own response.
      const other = await app.respond(party.address);
      await app.post(`${party.address}/reply/delete`, { id: other.id }, other.cookie);
      for (const path of [`${party.address}/reply`, `${party.address}/reply/delete`]) {
        const [removed, deleted] = [
          await app.get(path, guest.cookie),
          await app.get(path, other.cookie)
        ];
        expect(removed.status).toBe(deleted.status);
        expect(removed.headers.location).toBe(deleted.headers.location);
      }
      expect((await app.get(`/r/${guest.token}`)).status).toBe(404);
      expect((await app.get(`/r/${other.token}`)).status).toBe(404);
      expect((await app.respond(party.address, {}, guest.token)).status).toBe(OK);
    });

    test('while somebody changes the response ends without it', async () => {
      const party = await app.invite();
      const guest = await app.respond(party.address);
      const state = await stateNow(guest);
      const [removed, corrected, changed] = await Promise.all([
        app.takeOut(party, guest),
        app.correct(party, guest, { companion_adults: '1' }, { state }),
        changeFrom(guest, state, { note: 'New' })
      ]);
      expect(removed.status).toBe(OK);
      expect([OK, REFUSED]).toContain(corrected.status);
      expect([OK, REFUSED, 404]).toContain(changed.status);
      expect(await app.read(guest)).toBeUndefined();
      const late = await app.correct(party, guest);
      expect(late.status).toBe(OK);
      expect(late.headers['set-cookie']?.join()).toContain('host_done=gone');
    });
  });

  test('a confirmation is shown once, and the address says nothing', async () => {
    const party = await app.invite();
    const answer = await app.enter(party);
    expect(answer.headers.location).toBe(`${party.address}/host/guests`);
    const [cookie = ''] = answer.headers['set-cookie'] ?? [];
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie.includes('Rosa')).toBe(false);
    const sent = `${party.cookie}; ${cookie.split(';')[0]}`;
    const shown = await app.get(`${party.address}/host/guests`, sent);
    expect(shown.body).toContain('The guest has been added.');
    expect(shown.headers['set-cookie']?.join()).toContain('host_done=;');
    for (const other of ['host_done=other', 'host_done=__proto__', 'host_done=']) {
      const page = await app.get(`${party.address}/host/guests`, `${party.cookie}; ${other}`);
      expect(page.status).toBe(200);
      expect(page.body).not.toContain('The guest has been added.');
    }
  });

  test('pages of a long list show everything once', async () => {
    const party = await app.invite({}, [{ label: 'How?' }]);
    await app.query(
      `with added as (insert into response (event_id, guest_name, status, edit_token_hash)
         select $1::uuid, 'Guest ' || to_char(n, 'FM000') || '!', case when n <= 60 then 'yes' else 'no' end,
           $1::text || '-' || n from generate_series(1, 120) n returning id, status)
       insert into answer (event_id, response_id, question_id, value)
         select $1::uuid, id, $2, 'Answer' from added where status = 'yes'`,
      [party.id, party.questions[0]?.id]
    );
    const names = Array.from({ length: 120 }, (_, n) => `Guest ${String(n + 1).padStart(3, '0')}!`);
    const seen = async (pages: string[], path = '/host/guests') => {
      const found: string[] = [];
      for (const page of pages) {
        const { body } = await app.get(party.address + path + page, party.cookie);
        found.push(...names.filter((name) => body.includes(`>${name}<`)));
      }
      return found.sort();
    };
    expect(await seen(['', '?page=2', '?page=3'])).toEqual(names);
    expect(await seen(['?page=1'])).toHaveLength(50);
    expect(await seen(['?status=yes', '?status=yes&page=2'])).toEqual(names.slice(0, 60));
    // An address that makes no sense shows the nearest page.
    for (const page of ['?page=99', '?page=3']) expect(await seen([page])).toHaveLength(20);
    for (const page of ['?page=0', '?page=x', '?page=-1', '?status=x']) {
      expect(await seen([page])).toHaveLength(50);
    }
    const written = `/host/guests/answers?question=${party.questions[0]?.id}`;
    expect(await seen(['', '&page=2'], written)).toEqual(names.slice(0, 60));
    expect(await file(party)).toHaveLength(120);
    // Numbers count everybody, whatever the page shows.
    expect(await list(party, '?status=no&page=2')).toContain('Yes (60)');
  });

  test('500 responses are listed, summarized and exported in less than a second', async () => {
    const party = await app.invite(
      {},
      Array.from({ length: 5 }, () => ({ label: '🎉'.repeat(100) }))
    );
    await app.query(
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
      [party.id]
    );
    for (const path of ['', '?status=yes&page=10', '/answers', '/export']) {
      const address = `${party.address}/host/guests${path}`;
      const times: number[] = [];
      // Another test may keep the computer busy for a moment.
      while (times.length < 5 && !times.some((time) => time < 1000)) {
        const start = performance.now();
        expect((await app.get(address, party.cookie)).status).toBe(200);
        times.push(performance.now() - start);
      }
      expect(Math.min(...times)).toBeLessThan(1000);
    }
    const size = async (path: string) =>
      (await app.get(`${party.address}/host/${path}`, party.cookie)).bytes.length;
    expect(await size('guests')).toBeLessThan(500_000);
    expect(await size('guests/answers')).toBeLessThan(100_000);
    expect(await file(party)).toHaveLength(500 * 11);
  });

  test('times stand in the zone of the event', async () => {
    const party = await app.invite({ timezone: 'Asia/Tokyo', startsAt: inDays(5) });
    await app.respond(party.address);
    await app.query("update response set guest_status_at = '2026-06-01T20:05:00Z'");
    expect((await file(party))[0]).toMatchObject({ Time: '2026-06-02 05:05' });
    expect(await list(party)).toContain('2 Jun 2026, 05:05');
  });
});
