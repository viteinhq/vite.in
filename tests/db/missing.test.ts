import { describe, expect, test } from 'vitest';
import type { event } from '#lib/server/db/schema.ts';
import { stateOfPeople } from '#lib/server/expected-state.ts';
import { missingOf } from '../missing.ts';
import { inDays, useParty, type Party } from '../party.ts';
import { visibleText } from '../text.ts';
import { POSTGRES_VERSIONS } from './postgres.ts';

// Package 2.3: who is still missing, for how many people the host plans, and whom they have reminded.

const [OK, WRONG, REFUSED] = [303, 400, 409];
const HOUR = 1 / 24;
/** Any moment. */
const MARKED = expect.any(Date) as Date;
const BEFORE = { rsvpDate: '2099-06-01', rsvpDeadline: inDays(5) };
const AFTER = { rsvpDate: '2020-06-01', rsvpDeadline: inDays(-HOUR) };

describe.each(POSTGRES_VERSIONS)('missing guests on Postgres %i', (version) => {
  const app = useParty(version);
  const it = missingOf(app);
  const { assignments, expected } = it;

  const done = ({ headers }: { headers: { 'set-cookie'?: string[] } }) =>
    /host_done=(\w+)/.exec(headers['set-cookie']?.join() ?? '')?.[1];
  /** As if the host had moved the start now. By the clock of the database, like confirmations. */
  const move = ({ id }: Party) =>
    app.query('update event set rescheduled_at = clock_timestamp() where id = $1', [id]);
  const change = (party: Party, values: Partial<typeof event.$inferInsert>) =>
    app.set(party, values);
  /** Only the names of the rows, which stand in front. */
  const firstWords = (rows: string[], count = 2) =>
    rows.map((row) => row.split(' ').slice(0, count).join(' '));

  const LIST = [
    ...['Ada Muster + Ben Muster', 'Cem Kaya', 'Dora Roth + Emil Roth', 'Gino Ott'],
    ...['Hanna Graf + Ida Graf + Jan Graf', 'Anna Müller', 'Anna Keller + Leo Keller']
  ].join('\n');
  /** An event with every kind of response. */
  const gather = async (values: Partial<typeof event.$inferInsert> = {}) => {
    const party = await expected.inviteWith(LIST);
    const respond = async (fields: Record<string, string>, household?: string) => {
      const guest = await app.respond(party.address, fields);
      expect(guest.status).toBe(OK);
      if (household) await assignments.assign(party, guest, household);
      return guest;
    };
    const ada = await respond({ name: 'Ada', companion_adults: '1' }, 'Ada Muster');
    // Fits for sure, and the host has not confirmed that.
    const cem = await respond({ name: 'cem kaya' });
    const dora = await respond(
      { name: 'Dora', status: 'maybe', companion_children: '1' },
      'Dora Roth'
    );
    const gino = await respond({ name: 'Gino', status: 'no' }, 'Gino Ott');
    // Fits to two of them.
    const anna = await respond({ name: 'Anna' });
    const fritz = await respond({ name: 'Onkel Fritz', status: 'maybe' });
    await change(party, values);
    return { party, ada, cem, dora, gino, anna, fritz };
  };

  test.each([
    // Ada with Ben, Cem and Anna are certain. Dora with one and Fritz may come.
    ['without a deadline', {}, 4 + 3 + 3 + 2],
    ['before the deadline, silence is open', BEFORE, 4 + 3 + 3 + 2],
    ['before the deadline, silence is a no', { ...BEFORE, silenceMeans: 'no' }, 4 + 3 + 3 + 2],
    ['after the deadline, silence is open', AFTER, 4 + 3 + 3 + 2],
    // Neither Hanna and hers nor the rest of those who may have sent a response.
    ['after the deadline, silence is a no', { ...AFTER, silenceMeans: 'no' }, 4 + 3]
  ] as const)('all groups and both numbers are right %s', async (_, values, most) => {
    const { party, ada, dora } = await gather(values);
    const isNo = most === 7;
    const before = await it.look(party);
    expect(before).toMatchObject({ sure: 4, most });
    expect(firstWords(before.open)).toEqual(['Hanna Graf,']);
    expect(before.open[0]?.includes('counts as a no')).toBe(isNo);
    expect(firstWords(before.probable)).toEqual(['Cem Kaya', 'Anna Müller', 'Anna Keller,']);
    expect(before.probable.map((row) => row.includes('one of several'))).toEqual([
      ...[false, true, true]
    ]);
    expect(firstWords(before.maybe)).toEqual(['Dora Roth,', 'Onkel Fritz']);
    expect(before.unconfirmed).toEqual([]);

    // Everybody who comes or may come has to confirm the new date. Nobody is certain.
    await move(party);
    const moved = await it.look(party);
    expect(moved).toMatchObject({ sure: 0, most, open: before.open, probable: before.probable });
    expect(moved.maybe).toEqual([]);
    expect(firstWords(moved.unconfirmed, 1)).toEqual([
      ...['Ada', 'Dora'],
      // Without a household, the oldest one first.
      ...['cem', 'Anna', 'Onkel']
    ]);

    expect((await app.confirm(ada)).status).toBe(OK);
    expect((await app.confirm(dora)).status).toBe(OK);
    const confirmed = await it.look(party);
    expect(confirmed).toMatchObject({ sure: 2, most });
    expect(firstWords(confirmed.maybe, 1)).toEqual(['Dora']);
    expect(firstWords(confirmed.unconfirmed, 1)).toEqual(['cem', 'Anna', 'Onkel']);
  });

  test('two with the same first name: both carry the hint, and only the smaller one is left out', async () => {
    const party = await expected.inviteWith('Anna Müller\nAnna Keller + Leo Keller');
    expect(await it.look(party)).toMatchObject({ sure: 0, most: 3 });
    const anna = await app.respond(party.address, { name: 'Anna' });
    const seen = await it.look(party);
    expect(seen).toMatchObject({ sure: 1, most: 1 + 2, open: [] });
    for (const row of seen.probable) expect(row).toContain('one of several');
    // Each row leads to the place where the host says who it was.
    const { body } = await it.open(party);
    expect(body.split(`${party.address}/host/guests/assign?id=${anna.id}`)).toHaveLength(1 + 2);
    await assignments.assign(party, anna, 'Anna Keller');
    const decided = await it.look(party);
    expect(decided).toMatchObject({ sure: 1, most: 1 + 1, probable: [] });
    expect(firstWords(decided.open)).toEqual(['Anna Müller']);
  });

  test('says when everybody has responded, and how to begin without a list', async () => {
    const party = await app.invite();
    await app.respond(party.address, { name: 'Ada', status: 'maybe' });
    const without = visibleText((await it.open(party)).body);
    expect(without).toContain('Nobody is on your list yet.');
    expect(without).not.toContain('Everybody on your list');
    expect((await it.open(party)).body).toContain(`${party.address}/host/expected"`);
    expect(firstWords((await it.look(party)).maybe, 1)).toEqual(['Ada']);
    // The text for the group helps without a list, too.
    expect((await it.texts(party))[0]).toContain('No reply yet?');

    await expected.paste(party, 'Ben Roth');
    const ben = await app.respond(party.address, { name: 'Ben Roth' });
    expect(visibleText((await it.open(party)).body)).not.toContain('Everybody on your list');
    await assignments.assign(party, ben, 'Ben Roth');
    expect(visibleText((await it.open(party)).body)).toContain(
      'Everybody on your list has responded.'
    );
  });

  test('says that everybody has responded, and that some are not done yet', async () => {
    const party = await expected.inviteWith('Ada Muster\nBen Roth');
    const all = 'Everybody on your list has responded';
    const some = `${all}, but not everybody has decided or confirmed the date yet.`;
    const text = async (query = '') => visibleText((await it.open(party, query)).body);
    const respond = async (name: string, status: string, household?: string) => {
      const guest = await app.respond(party.address, { name, status });
      if (household) await assignments.assign(party, guest, household);
      return guest;
    };
    await respond('Ada', 'maybe', 'Ada Muster');
    expect(await text()).not.toContain(all);
    const ben = await respond('Ben Roth', 'yes');
    // Only the host knows whether it was him.
    expect(await text()).not.toContain(all);
    await assignments.assign(party, ben, 'Ben Roth');
    expect(await text()).toContain(some);
    // Whatever part of the list is open.
    expect(await text('?reminded=yes')).toContain(some);
    await move(party);
    expect(await text()).toContain(some);
  });

  test('speaks of one person as of one', async () => {
    const party = await app.invite();
    const text = async (language: string) =>
      visibleText((await it.open(party, '', language)).body).replaceAll(/\s+/g, ' ');
    expect(await text('en')).toContain('0 are certain to come');
    await app.respond(party.address, { name: 'Ada' });
    expect(await text('en')).toContain('1 is certain to come');
    expect(await text('de')).toContain('1 ist sicher dabei');
    await app.respond(party.address, { name: 'Ben' });
    expect(await text('en')).toContain('2 are certain to come');
    expect(await text('de')).toContain('2 sind sicher dabei');
  });

  describe('a mark', () => {
    test('is stored for several at once, and changes nothing else', async () => {
      const party = await expected.inviteWith('Ada\nBen + Cleo\nDora');
      const other = await expected.inviteWith('Ada');
      const rows = () =>
        app.query<{ updated_at: Date }>(
          `select id, event_id, position, created_at, updated_at, entry_key, entry_line
           from household where event_id = $1 order by position`,
          [party.id]
        );
      const [before, event] = [await rows(), await app.readEvent(party)];
      const states = (await expected.households(party)).map((it) => stateOfPeople(it.people));
      const start = Date.now();
      const answer = await it.mark(party, 'Ada', 'Ben');
      expect(answer.status).toBe(OK);
      expect(answer.headers.location).toBe(it.base(party));
      expect(done(answer)).toBe('reminded');
      const first = await it.reminders(party);
      expect(first).toMatchObject({ Ada: MARKED, Ben: MARKED, Dora: null });
      // The clock of the database may run a little differently.
      expect(Math.abs((first.Ada?.getTime() ?? 0) - start)).toBeLessThan(60_000);
      expect(await it.reminders(other)).toEqual({ Ada: null });
      // Neither the household nor the event counts as changed, so open forms stay valid.
      expect(await rows()).toEqual(before);
      expect(await app.readEvent(party)).toEqual(event);
      expect(
        (await expected.households(party)).map((household) => stateOfPeople(household.people))
      ).toEqual(states);
      // The same form once more only moves the time.
      expect((await it.mark(party, 'Ada', 'Ben')).status).toBe(OK);
      const second = await it.reminders(party);
      expect(second.Ada?.getTime()).toBeGreaterThanOrEqual(first.Ada?.getTime() ?? Infinity);
      expect(second.Dora).toBeNull();
      const rowsNow = (await it.look(party)).open;
      expect(rowsNow.map((row) => row.includes('last reminded on'))).toEqual([true, true, false]);
    });

    test('filters the households, and never the numbers', async () => {
      const party = await expected.inviteWith('Ada\nBen + Cleo\nDora');
      await app.respond(party.address, { name: 'Onkel Fritz', status: 'maybe' });
      const ids = [await it.idOf(party, 'Ada')];
      const answer = await it.markAll(party, ids, { query: '?reminded=no' });
      expect(answer.headers.location).toBe(`${it.base(party)}?reminded=no`);
      const numbers = { sure: 0, most: 5 };
      const all = await it.look(party);
      expect(all).toMatchObject(numbers);
      expect([all.open.length, all.maybe.length]).toEqual([3, 1]);
      const yes = await it.look(party, '?reminded=yes');
      expect(yes).toMatchObject({ ...numbers, maybe: [] });
      expect(firstWords(yes.open, 1)).toEqual(['Ada']);
      const no = await it.look(party, '?reminded=no');
      expect(no).toMatchObject({ ...numbers, maybe: [] });
      expect(firstWords(no.open, 1)).toEqual(['Ben,', 'Dora']);
      // Anything else shows everybody, and never gets into the address.
      expect(await it.look(party, '?reminded=//other.example')).toEqual(all);
      const odd = await it.markAll(party, ids, { query: '?reminded=//other.example' });
      expect(odd.headers.location).toBe(it.base(party));
    });

    test('stays when somebody answers and when the date moves', async () => {
      const party = await expected.inviteWith('Ada Muster\nBen Roth');
      await it.mark(party, 'Ada Muster', 'Ben Roth');
      const before = await it.reminders(party);
      const ada = await app.respond(party.address, { name: 'Ada Muster', status: 'maybe' });
      await assignments.assign(party, ada, 'Ada Muster');
      await app.change(ada, { name: 'Ada Muster' });
      await move(party);
      await assignments.undo(party, ada);
      expect(await it.reminders(party)).toEqual(before);
      for (const row of (await it.look(party)).probable) expect(row).toContain('last reminded on');
    });

    test('goes along when households are merged or split', async () => {
      const party = await expected.inviteWith('Ada\nBen\nCleo\nDora\nEva + Finn');
      const merge = async (one: string, other: string) => {
        const [a, b] = [await expected.person(party, one), await expected.person(party, other)];
        const sent = await expected.edit(party, a.household.id, 'merge', {
          ...{ state: a.state, other: `${b.household.id}.${b.state}` }
        });
        expect(sent.status).toBe(OK);
      };
      await it.mark(party, 'Ada');
      await app.query(
        "update household set reminded_at = now() - interval '2 days' where id = $1",
        [await it.idOf(party, 'Ada')]
      );
      await it.mark(party, 'Ben', 'Dora', 'Eva');
      const before = await it.reminders(party);
      // The later one counts, whichever household stays. One that has never been reminded adds nothing.
      await merge('Ada', 'Ben');
      await merge('Cleo', 'Dora');
      const eva = await expected.person(party, 'Eva');
      const split = await expected.edit(party, eva.household.id, 'split', {
        ...{ state: eva.state, person: eva.id }
      });
      expect(split.status).toBe(OK);
      expect(await it.reminders(party)).toEqual({
        ...{ Ada: before.Ben, Cleo: before.Dora, Eva: before.Eva, Finn: before.Eva }
      });
    });

    test('needs a household, and says when one of them is gone', async () => {
      const party = await expected.inviteWith('Ada\nBen');
      const nothing = await it.markAll(party, []);
      expect(nothing.status).toBe(WRONG);
      expect(visibleText(nothing.body)).toContain('Choose at least one household.');
      const ids = [await it.idOf(party, 'Ada'), await it.idOf(party, 'Ben')];
      const ben = await expected.person(party, 'Ben');
      await expected.remove(party, `id=${ben.household.id}`, ben.state);
      const answer = await it.markAll(party, ids);
      expect(done(answer)).toBe('reminded_some');
      expect(await it.reminders(party)).toEqual({ Ada: MARKED });
      // The same one twice is one.
      expect(done(await it.markAll(party, ids.slice(0, 1).concat(ids.slice(0, 1))))).toBe(
        'reminded'
      );
    });
  });

  describe('reminders', () => {
    const offers = async (party: Party) => {
      const { body } = await it.open(party);
      const boxes = body.split('name="household"').length - 1;
      return { boxes, texts: (await it.texts(party)).length, text: visibleText(body) };
    };

    test.each([
      ['after the start', { startsAt: inDays(-HOUR) }, 'The event has started.'],
      ['of a cancelled event', { status: 'cancelled' }, 'The event is cancelled.'],
      [
        'of an event that was cancelled before its start',
        { status: 'cancelled', startsAt: inDays(-HOUR) },
        'The event is cancelled.'
      ]
    ] as const)('do not exist %s, neither on the page nor on the server', async (...given) => {
      const [, changes, reason] = given;
      const { party } = await gather();
      await move(party);
      expect(await offers(party)).toMatchObject({ boxes: 3, texts: 3 });
      const before = await it.look(party);
      await change(party, changes);
      const { text, ...offered } = await offers(party);
      expect(offered).toEqual({ boxes: 0, texts: 0 });
      expect(text).toContain(reason);
      // Who is missing stays visible.
      const after = await it.look(party);
      expect(firstWords(after.open)).toEqual(firstWords(before.open));
      expect(firstWords(after.unconfirmed)).toEqual(firstWords(before.unconfirmed));
      const refused = await it.mark(party, 'Hanna Graf');
      expect(refused.status).toBe(REFUSED);
      expect(visibleText(refused.body)).toContain('Nothing is marked.');
      expect(visibleText(refused.body)).toContain(reason);
      expect((await it.reminders(party))['Hanna Graf']).toBeNull();
    });

    test('do not exist for a draft', async () => {
      const party = await app.invite({ status: 'draft' });
      await expected.paste(party, 'Ada');
      for (const answer of [await it.open(party), await it.mark(party, 'Ada')]) {
        expect(answer.status).toBe(OK);
        expect(answer.headers.location).toBe(`${party.address}/host/preview`);
      }
      expect(await it.reminders(party)).toEqual({ Ada: null });
    });

    test('are only for guests who can still do something while responses are closed', async () => {
      const { party, dora } = await gather();
      await move(party);
      await app.confirm(dora);
      await change(party, { responsesClosedAt: inDays(-HOUR) });
      const { text, boxes } = await offers(party);
      // Only Ada, who can confirm the date. Nobody can respond anew or decide to come.
      expect(boxes).toBe(1);
      expect(text).toContain('new ones are not possible');
      expect(text).toContain('can only decline now');
      const [group = '', own = '', ...rest] = await it.texts(party);
      expect(rest).toEqual([]);
      expect(group).toContain('The date is new.');
      expect(group).not.toMatch(/No reply yet|Not sure yet/);
      expect(own).toContain('Does it still fit?');
      // A reminder that was sent before can still be noted.
      expect((await it.mark(party, 'Hanna Graf')).status).toBe(OK);
    });

    test('are not for guests without a link, whom the host has entered', async () => {
      const party = await expected.inviteWith('Ada Muster\nBen Roth');
      const household = await assignments.valueFor(party, 'Ada Muster');
      const entered = await app.enter(party, { name: 'Ada', status: 'maybe', household });
      expect(entered.status).toBe(OK);
      const [row = ''] = (await it.look(party)).maybe;
      expect(row).toContain('Ask them directly');
      expect(row).not.toContain('Remind with WhatsApp');
      // Ben and the group, and no question for those who are undecided.
      const texts = await it.texts(party);
      expect(texts).toHaveLength(2);
      for (const text of texts) expect(text).not.toMatch(/Not sure|clear by now/);
      expect((await it.mark(party, 'Ada Muster')).status).toBe(OK);
    });

    test('have the language of the event, and differ with the situation', async () => {
      const { party } = await gather({ ...BEFORE, locale: 'de-CH' });
      expect(await it.texts(party)).toEqual([
        expect.stringContaining('Kleine Erinnerung an alle: Party'),
        expect.stringContaining('Eine kurze Antwort bis 1. Juni'),
        expect.stringContaining('Steht schon fest, ob es klappt?')
      ]);
      await change(party, { ...AFTER, silenceMeans: 'no' });
      expect((await it.texts(party))[1]).toContain('Eine Zusage ist noch möglich');
      await move(party);
      expect((await it.texts(party))[2]).toContain('Passt es noch?');
      await app.query('update event set reinstated_at = clock_timestamp() where id = $1', [
        party.id
      ]);
      expect((await it.texts(party))[2]).toContain('Findet doch statt: Party');
    });
  });

  test('a request without a place to compare names says so, and nothing is marked', async () => {
    const { party, guests } = await assignments.gather('Anna Müller\nBen', 'Anna Müller');
    const pairs = await assignments.certain(party);
    const client = await app.connect();
    try {
      await client.query('begin');
      await client.query('select 1 from event where id = $1 for update', [party.id]);
      const sent = Array.from({ length: 13 }, () => assignments.confirm(party, pairs));
      // The first answer is the one without a place. All others keep theirs while they wait.
      await Promise.race(sent);
      const [page, form] = await Promise.all([it.open(party), it.markAll(party, [])]);
      expect([page.status, form.status]).toEqual([503, 503]);
      expect(visibleText(page.body)).toContain('You can load this page again in a moment.');
      expect(visibleText(form.body)).toContain('Nothing was saved.');
      await Promise.all(sent);
    } finally {
      await client.query('rollback');
      client.release();
    }
    expect(guests).toHaveLength(1);
    expect((await it.open(party)).status).toBe(200);
  });

  test('200 households fit into forms with less than 100 fields, and each is marked', async () => {
    const party = await expected.inviteWith(
      Array.from({ length: 200 }, (_, n) => `Gast ${n} Muster${n}`).join('\n')
    );
    const { body } = await it.open(party);
    const forms = body
      .split('<form')
      .slice(1)
      .map((form) => form.split('</form>')[0] ?? '')
      .map((form) =>
        [...form.matchAll(/name="household"[^>]*value="([^"]+)"/g)].map(([, id = '']) => id)
      )
      .filter((ids) => ids.length > 0);
    expect(forms.map(({ length }) => length)).toEqual([50, 50, 50, 50]);
    for (const ids of forms) expect((await it.markAll(party, ids)).status).toBe(OK);
    expect(Object.values(await it.reminders(party)).filter((at) => at === null)).toEqual([]);
  });

  test(
    '500 responses and 200 households answer in less than a second',
    { timeout: 240_000 },
    async () => {
      const party = await app.invite();
      await app.crowd(party);
      // The worst names of package 2.2: each one is compared with each other one.
      await app.query(
        `with added as (
         insert into household (event_id, position) select $1::uuid, n
         from generate_series(1, 200) n returning id, position
       )
       insert into invitee (household_id, name, position)
       select id, 'Müller ' || chr(97 + position % 26) || 'ö' || position || 'x' || n || ' ' || repeat('ä', 60), n
       from added, generate_series(1, 3) n where n < 3 or position <= 100`,
        [party.id]
      );
      await app.query(
        `with numbered as (
         select id, row_number() over (order by id) as n from response where event_id = $1
       )
       update response set status = case when n % 3 = 0 then 'maybe' else 'yes' end, guest_name =
         case when n % 2 = 0 then 'müller' else
           chr(97 + (1 + n % 200)::int % 26) || 'oe' || 1 + n % 200 || 'x1 müller ' || repeat('ä', 60) end
       from numbered where numbered.id = response.id`,
        [party.id]
      );
      let fastest = Infinity;
      let bytes = 0;
      const end = performance.now() + 30_000;
      for (let round = 0; round < 3 || (fastest >= 1000 && performance.now() < end); round++) {
        const start = performance.now();
        const answer = await it.open(party);
        expect(answer.status).toBe(200);
        fastest = Math.min(fastest, performance.now() - start);
        bytes = answer.bytes.length;
      }
      // All households are open, so that each row has its link, with half of the responses undecided.
      await app.query(
        "update response set guest_name = 'Otto', status = 'maybe' where event_id = $1",
        [party.id]
      );
      const start = performance.now();
      const open = await it.open(party);
      const time = performance.now() - start;
      expect((await it.look(party)).open).toHaveLength(200);
      console.info(
        `suggestions: ${Math.round(fastest)} ms, ${bytes} bytes; ` +
          `all open: ${Math.round(time)} ms, ${open.bytes.length} bytes`
      );
      expect(fastest).toBeLessThan(1000);
      expect(time).toBeLessThan(1000);
      expect(Math.max(bytes, open.bytes.length)).toBeLessThan(1_000_000);
    }
  );
});
