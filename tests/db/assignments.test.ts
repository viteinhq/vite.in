import { randomUUID } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { describe, expect, test } from 'vitest';
import type { event } from '#lib/server/db/schema.ts';
import { stateOf } from '#lib/server/response-state.ts';
import { assignmentsOf } from '../assignments.ts';
import { inDays, useParty, type Guest, type Party } from '../party.ts';
import { visibleText } from '../text.ts';
import { POSTGRES_VERSIONS } from './postgres.ts';

// Package 2.2: to whom on the list each response belongs. Every form is sent without its page.

/** The answers of the server: stored, wrong, or not possible as it is now. */
const [OK, WRONG, REFUSED] = [303, 400, 409];
const HOUR = 1 / 24;

const STATES: [string, Partial<typeof event.$inferInsert>][] = [
  ['open', {}],
  ['closed', { responsesClosedAt: inDays(-HOUR) }],
  ['after the start', { startsAt: inDays(-HOUR) }],
  ['cancelled', { status: 'cancelled' }],
  ['cancelled after the start', { status: 'cancelled', startsAt: inDays(-HOUR) }]
];
const LIST = 'Anna Müller\nTom Weber + Lea Weber + Mia (Kind)\nBeat Roth\nAnna Keller';

describe.each(POSTGRES_VERSIONS)('responses and households on Postgres %i', (version) => {
  const app = useParty(version);
  const it = assignmentsOf(app);
  const { expected } = it;

  const done = ({ headers }: { headers: { 'set-cookie'?: string[] } }) =>
    /host_done=(\w+)/.exec(headers['set-cookie']?.join() ?? '')?.[1];
  const page = async (party: Party, query = '') => {
    const { status, body } = await app.get(it.base(party) + query, party.cookie);
    expect(status).toBe(200);
    return body;
  };
  /** The text of the row of a guest. */
  const row = async (party: Party, { id }: { id: string }, query = '') => {
    const html = await page(party, query);
    const row = html.split('<li').find((part) => part.includes(`remove?id=${id}`)) ?? '';
    return visibleText(`<li${row}`);
  };
  const names = (party: Party, guests: { id: string }[]) =>
    Promise.all(guests.map((guest) => it.nameOf(party, guest)));
  const firstOf = async (party: Party) => {
    const [first] = await app.query<{ id: string }>(
      'select id from response where event_id = $1 limit 1',
      [party.id]
    );
    return first?.id ?? '';
  };
  const wholeRow = async ({ id }: { id: string }) =>
    (await app.query('select * from response where id = $1', [id]))[0];

  describe.each(STATES)('of an event that is %s', (_, changes) => {
    test('are assigned, changed and taken back', async () => {
      const { party, guests } = await it.gather(LIST, 'Anna Müller', 'Beat R.', 'Somebody');
      const [anna, beat, other] = guests as [Guest, Guest, Guest];
      await app.set(party, changes);
      expect((await it.confirm(party)).status).toBe(OK);
      expect(await names(party, guests)).toEqual(['Anna Müller', '', '']);
      expect((await it.assign(party, beat, 'Beat Roth')).status).toBe(OK);
      expect((await it.nobody(party, other)).status).toBe(OK);
      expect(await names(party, guests)).toEqual(['Anna Müller', 'Beat Roth', 'none']);
      expect((await it.assign(party, anna, 'Anna Keller')).status).toBe(OK);
      expect((await it.assign(party, other, 'Tom Weber')).status).toBe(OK);
      expect((await it.undo(party, beat)).status).toBe(OK);
      expect(await names(party, guests)).toEqual([
        ...['Anna Keller', '', 'Tom Weber + Lea Weber + Mia']
      ]);
      expect((await it.nobody(party, anna)).status).toBe(OK);
      expect((await it.undo(party, anna)).status).toBe(OK);
      expect(await it.decision(anna)).toBe('');
    });
  });

  test('of a draft do not exist yet', async () => {
    const party = await expected.inviteWith(LIST, { status: 'draft' });
    for (const answer of [
      await app.get(`${it.base(party)}/assign?id=${randomUUID()}`, party.cookie),
      await app.get(`${it.base(party)}/certain`, party.cookie),
      await it.confirm(party, `${randomUUID()}.${randomUUID()}`),
      await it.assign(party, { id: randomUUID() }, 'Anna Müller')
    ]) {
      expect(answer.status).toBe(303);
      expect(answer.headers.location).toBe(`${party.address}/host/preview`);
    }
  });

  describe('a suggestion', () => {
    test('stands at every response without a household, and is not stored', async () => {
      const { party, guests } = await it.gather(
        ...([LIST, 'anna mueller', 'Anna', 'Tom W.', 'Nobody Known'] as const)
      );
      const [full, several, likely, nothing] = guests as [Guest, Guest, Guest, Guest];
      expect(await row(party, full)).toContain('Suggestion: Anna Müller (certain)');
      expect(await row(party, several)).toContain('Matches several households on your list.');
      expect(await row(party, likely)).toContain(
        'Suggestion: Tom Weber, Lea Weber, Mia (child) (likely)'
      );
      expect(await row(party, nothing)).toContain('Not assigned to a household yet.');
      expect(await page(party)).toContain('Confirm 1 certain household');
      expect(await names(party, guests)).toEqual(['', '', '', '']);

      // The page for one response has no choice made in advance, and offers every household.
      const choice = await page(party, `/assign?id=${several.id}`);
      const text = visibleText(choice);
      expect(text).toContain('Several households match.');
      expect(choice.slice(choice.indexOf('<main'))).not.toMatch(
        /<option value="[^"]+"[^>]* selected/
      );
      for (const name of ['Anna Müller', 'Anna Keller']) {
        expect(choice).toContain(`name="household" value="${await it.valueFor(party, name)}"`);
      }
      expect(choice.match(/<option value="[^"]+"/g)).toHaveLength(4);
    });

    test('uses the names of companions, also of those who were entered later', async () => {
      const { party, guests } = await it.gather(LIST, 'Anna');
      const [anna] = guests as [Guest];
      expect(await row(party, anna)).toContain('Matches several');
      await app.change(anna, { name: 'Anna', companion_adults: '1', adult_names: 'Beat Roth' });
      expect(await row(party, anna)).toContain('Matches several');
      await app.change(anna, { name: 'Sam', companion_adults: '1', adult_names: 'Beat Roth' });
      expect(await row(party, anna)).toContain('Suggestion: Beat Roth (certain)');
    });

    test('is confirmed, refused or taken back, and the list says which of them', async () => {
      const { party, guests } = await it.gather(LIST, 'Anna Müller');
      const [anna] = guests as [Guest];
      const told = async (answer: Parameters<typeof done>[0], language: string) => {
        const cookie = `${party.cookie}; host_done=${done(answer)}`;
        return visibleText((await app.get(it.base(party), cookie, language)).body);
      };
      const assigned = await it.assign(party, anna, 'Anna Müller');
      expect(await told(assigned, 'de')).toContain('Die Zuordnung ist gespeichert.');
      expect(await told(assigned, 'en')).toContain('The household has been saved.');
      const nobody = await it.nobody(party, anna);
      expect(await told(nobody, 'de')).toContain('gehört zu niemandem auf deiner Liste');
      expect(await told(nobody, 'en')).toContain('belongs to nobody on your list');
      const taken = await it.undo(party, anna);
      expect(await told(taken, 'de')).toContain('Die Zuordnung ist aufgehoben.');
      expect(await told(taken, 'en')).toContain('The assignment has been undone.');
    });

    test('ends with «not on my list», and comes back afterwards', async () => {
      const { party, guests } = await it.gather(LIST, 'Anna Müller');
      const [anna] = guests as [Guest];
      await it.nobody(party, anna);
      expect(await row(party, anna)).toContain('Not on your list.');
      expect(await row(party, anna)).not.toContain('Suggestion');
      expect(await page(party)).not.toContain('/certain"');
      expect(await it.certain(party)).toBe('');
      await it.undo(party, anna);
      expect(await row(party, anna)).toContain('Suggestion: Anna Müller (certain)');
    });

    test('also names a household that has a response already', async () => {
      const { party, guests } = await it.gather(LIST, 'Tom Weber', 'Lea Weber');
      const [tom, lea] = guests as [Guest, Guest];
      await it.assign(party, tom, 'Tom Weber');
      expect(await row(party, lea)).toContain('Suggestion: Tom Weber, Lea Weber');
      const choice = visibleText(await page(party, `/assign?id=${lea.id}`));
      expect(choice).toContain('Tom Weber, Lea Weber, Mia (child) (has responded)');
      await it.confirm(party);
      expect(await it.nameOf(party, lea)).toBe('Tom Weber + Lea Weber + Mia');
    });
  });

  describe('confirming all that are certain', () => {
    test('touches nothing else, whatever page of the list it is on', async () => {
      const list = Array.from({ length: 70 }, (_, n) => `Guest Number${n}x`).join('\n');
      const party = await expected.inviteWith(`${list}\nAnna Müller\nAnna Keller\nAnna Müller`);
      await app.query(
        `insert into response (event_id, guest_name, status, edit_token_hash)
         select $1::uuid, 'Number' || n || 'x guest', 'yes', $1::text || '-' || n
         from generate_series(0, 69) n`,
        [party.id]
      );
      const others = [];
      for (const name of ['Anna Müller', 'Anna', 'Anna K.', 'Guest Number5', 'Nobody Known']) {
        others.push(await app.respond(party.address, { name }));
      }
      const nobody = await app.respond(party.address, { name: 'Guest Number1x' });
      await it.nobody(party, nobody);
      expect(await page(party)).toContain('Confirm 70 certain households');
      const answer = await it.confirm(party);
      expect({ status: answer.status, done: done(answer) }).toEqual({
        ...{ status: OK, done: 'assigned' }
      });
      expect(await names(party, others)).toEqual(['', '', '', '', '']);
      expect(await it.decision(nobody)).toBe('none');
      const pairs = await app.query<{ guest: string; expected: string }>(
        `select guest_name as guest, name as expected from response
         join invitee on invitee.household_id = response.household_id where event_id = $1`,
        [party.id]
      );
      expect(pairs).toHaveLength(70);
      for (const pair of pairs) {
        expect(pair.guest.split(' ').reverse().join(' ').toLowerCase()).toBe(
          pair.expected.toLowerCase()
        );
      }
    });

    test('leaves out a response that arrives in the meantime', async () => {
      const { party, guests } = await it.gather(LIST, 'Anna Müller');
      const pairs = await it.certain(party);
      const late = await app.respond(party.address, { name: 'Beat Roth' });
      const answer = await it.confirm(party, pairs);
      expect(done(answer)).toBe('assigned');
      expect(await names(party, [...guests, late])).toEqual(['Anna Müller', '']);

      // The same when both happen at the same moment.
      for (let times = 0; times < 5; times++) {
        const next = await it.gather(LIST, 'Anna Müller');
        const shown = await it.certain(next.party);
        const [, added] = await Promise.all([
          it.confirm(next.party, shown),
          app.respond(next.party.address, { name: 'Beat Roth' })
        ]);
        expect(added.status).toBe(OK);
        expect(await names(next.party, [...next.guests, added])).toEqual(['Anna Müller', '']);
      }
    });

    test('calculates again, so nothing counts that has changed since', async () => {
      const list = 'Ada One\nBen Two\nCem Three\nDora Four\nEmil Five\nFay Six\nGil Seven';
      const { party, guests } = await it.gather(
        ...([
          list,
          'Ada One',
          'Ben Two',
          'Cem Three',
          'Dora Four',
          'Emil Five',
          'Fay Six'
        ] as const),
        'Gil Seven'
      );
      const [ada, ben, cem, dora, , fay, gil] = guests as [
        ...[Guest, Guest, Guest, Guest, Guest, Guest, Guest]
      ];
      const pairs = await it.certain(party);
      // A guest has another name now, and another one has deleted the response.
      await app.change(ada, { name: 'Ada' });
      await app.post(`${ben.address}/reply/delete`, { id: ben.id }, ben.cookie);
      // Somebody else has decided, on another device.
      await it.assign(party, cem, 'Ada One');
      await it.nobody(party, fay);
      await it.assign(party, gil, 'Gil Seven');
      // There are two of them now.
      await expected.paste(party, 'Dora Four');
      const answer = await it.confirm(party, pairs);
      expect({ status: answer.status, done: done(answer) }).toEqual({
        ...{ status: OK, done: 'assigned_some' }
      });
      expect(await names(party, guests)).toEqual([
        ...['', undefined, 'Ada One', '', 'Emil Five', 'none', 'Gil Seven']
      ]);
      expect(await it.decision(dora)).toBe('');
      const told = await app.get(
        it.base(party),
        `${party.cookie}; ${answer.headers['set-cookie']?.[0]?.split(';')[0]}`
      );
      expect(visibleText(told.body)).toContain('Not all of these households are saved.');
    });

    test.each([
      ['another household has the same name', 'insert', ''],
      ['the guest has another name', 'rename', ''],
      ['a companion has another name', 'companion', ''],
      ['the household has other names', 'household', ''],
      ['the host has decided', 'decide', 'none'],
      ['the household is gone', 'remove', ''],
      ['the household is a part of another one', 'merge', ''],
      ['the link of the host is revoked', 'revoke', ''],
      ['somebody else is expected, too', 'other', 'Anna Müller']
    ])('looks again under the lock whether %s', async (_, what, expectedName) => {
      const { party, guests } = await it.gather(LIST, 'Anna Müller');
      const [anna] = guests as [Guest];
      await app.change(anna, {
        ...{ name: 'Anna Müller', companion_adults: '1', adult_names: 'Somebody' }
      });
      const pairs = await it.certain(party);
      const client = await app.connect();
      try {
        await client.query('begin');
        await client.query('select 1 from event where id = $1 for update', [party.id]);
        const confirming = it.confirm(party, pairs);
        // The names are compared by then, and only the lock is missing.
        await expect
          .poll(async () => {
            const [row] = await app.query<{ count: number }>(
              `select count(*)::int as count from pg_stat_activity
               where wait_event_type = 'Lock' and datname = current_database()`
            );
            return row?.count;
          })
          .toBe(1);
        const add = (name: string) =>
          client.query(
            `with added as (
               insert into household (event_id, position) values ($1, 99) returning id
             )
             insert into invitee (household_id, name, position) select id, $2, 1 from added`,
            [party.id, name]
          );
        if (what === 'insert') await add('Anna Mueller');
        if (what === 'other') await add('Somebody New');
        if (what === 'rename') {
          await client.query("update response set guest_name = 'Anna' where id = $1", [anna.id]);
        }
        if (what === 'companion') {
          await client.query("update companion set name = 'Beat Roth' where response_id = $1", [
            anna.id
          ]);
        }
        if (what === 'household') {
          await client.query(
            `update invitee set name = 'Anna Meier' where name = 'Anna Müller'
             and household_id in (select id from household where event_id = $1)`,
            [party.id]
          );
        }
        const householdOf = `select household_id from invitee join household h on h.id = household_id
          where event_id = $1 and name`;
        if (what === 'merge') {
          await client.query(
            `update invitee set household_id = (${householdOf} = 'Beat Roth'), position = 2
             where household_id = (${householdOf} = 'Anna Müller')`,
            [party.id]
          );
          await client.query(
            `delete from household where event_id = $1
             and id not in (select household_id from invitee)`,
            [party.id]
          );
        }
        if (what === 'remove') {
          await client.query(`delete from household where id = (${householdOf} = 'Anna Müller')`, [
            party.id
          ]);
        }
        if (what === 'revoke') {
          await client.query('update host_link set revoked_at = now() where event_id = $1', [
            party.id
          ]);
        }
        if (what === 'decide') {
          await client.query('update response set not_on_list = true where id = $1', [anna.id]);
        }
        await client.query('commit');
        const answer = await confirming;
        if (what === 'revoke') expect(answer.status).toBe(404);
        else expect(done(answer)).toBe(what === 'other' ? 'assigned' : 'assigned_some');
        expect(await it.nameOf(party, anna)).toBe(expectedName);
      } finally {
        await client.query('rollback');
        client.release();
      }
    });

    test('only stores a pair that was shown, not another certain one', async () => {
      const { party, guests } = await it.gather(LIST, 'Anna Müller', 'Beat Roth');
      const [anna, beat] = guests as [Guest, Guest];
      const other = (await expected.person(party, 'Beat Roth')).household.id;
      const answer = await it.confirm(party, `${anna.id}.${other}`);
      expect(done(answer)).toBe('assigned_some');
      expect(await names(party, [anna, beat])).toEqual(['', '']);
    });

    test('twice does no harm, also at the same moment', async () => {
      const { party, guests } = await it.gather(LIST, 'Anna Müller', 'Beat Roth');
      const pairs = await it.certain(party);
      const answers = await Promise.all([1, 2, 3].map(() => it.confirm(party, pairs)));
      answers.push(await it.confirm(party, pairs));
      expect(answers.map(done)).toEqual(answers.map(() => 'assigned'));
      expect(await names(party, guests)).toEqual(['Anna Müller', 'Beat Roth']);
      const nothing = visibleText(await page(party, '/certain'));
      expect(nothing).toContain('no certain households to confirm');
    });
  });

  describe('nobody overwrites a decision that they have not seen', () => {
    test('of another device', async () => {
      const { party, guests } = await it.gather(LIST, 'Anna');
      const [anna] = guests as [Guest];
      await it.assign(party, anna, 'Anna Müller');
      const stored = (await it.decision(anna)) ?? '';
      const attempts = [
        () => it.assign(party, anna, 'Anna Keller', { seen: '' }),
        () => it.nobody(party, anna, { seen: '' }),
        () => it.undo(party, anna, { seen: 'none' }),
        () => it.assign(party, anna, 'Anna Keller', { seen: randomUUID() }),
        () => it.assign(party, anna, 'Anna Keller', { seen: 'x'.repeat(5000) })
      ];
      for (const attempt of attempts) {
        const answer = await attempt();
        expect(answer.status).toBe(REFUSED);
        expect(visibleText(answer.body)).toContain('Something else has been decided');
        expect(visibleText(answer.body)).toContain('Household: Anna Müller');
        // The page is about what is stored now, so the next form can count.
        expect(answer.body).toContain(`name="seen" value="${stored}"`);
        expect(await it.decision(anna)).toBe(stored);
      }
      expect((await it.assign(party, anna, 'Anna Keller')).status).toBe(OK);
      expect(await it.nameOf(party, anna)).toBe('Anna Keller');
    });

    test('at the same moment, and the same form twice is no conflict', async () => {
      for (let times = 0; times < 5; times++) {
        const { party, guests } = await it.gather(LIST, 'Anna');
        const [anna] = guests as [Guest];
        const answers = await Promise.all([
          it.assign(party, anna, 'Anna Müller', { seen: '' }),
          it.assign(party, anna, 'Anna Keller', { seen: '' }),
          it.nobody(party, anna, { seen: '' })
        ]);
        expect(answers.map(({ status }) => status).sort()).toEqual([OK, REFUSED, REFUSED]);
        const winner = ['Anna Müller', 'Anna Keller', 'none'][
          answers.findIndex(({ status }) => status === OK)
        ];
        expect(await it.nameOf(party, anna)).toBe(winner);
      }
      const { party, guests } = await it.gather(LIST, 'Anna');
      const [anna] = guests as [Guest];
      const same = await Promise.all(
        [1, 2, 3].map(() => it.assign(party, anna, 'Anna Müller', { seen: '' }))
      );
      expect(same.map(({ status }) => status)).toEqual([OK, OK, OK]);
    });

    test('a household with other people than before is asked about again', async () => {
      const { party, guests } = await it.gather(LIST, 'Beat');
      const [beat] = guests as [Guest];
      const household = await it.valueFor(party, 'Beat Roth');
      const { id, household: stored } = await expected.person(party, 'Beat Roth');
      await expected.edit(party, stored.id, 'people', {
        ...{ ...expected.peopleFields(stored.people), [`name_${id}`]: 'Cleo Roth' }
      });
      const changed = await it.send(party, beat, 'assign', { household });
      expect(changed.status).toBe(REFUSED);
      expect(visibleText(changed.body)).toContain('has changed in the meantime or is no longer');
      const cleo = await expected.person(party, 'Cleo Roth');
      const last = await it.valueFor(party, 'Cleo Roth');
      await expected.remove(party, `id=${cleo.household.id}`, cleo.state);
      const gone = await it.send(party, beat, 'assign', { household: last });
      expect(gone.status).toBe(REFUSED);
      expect(await it.decision(beat)).toBe('');
      // Without any choice, the page says what is missing.
      const missing = await it.send(party, beat, 'assign', {});
      expect(missing.status).toBe(WRONG);
      expect(visibleText(missing.body)).toContain('Choose a household.');
    });
  });

  describe('nothing loses a response', () => {
    test('another name or another answer of the guest keeps the household', async () => {
      const { party, guests } = await it.gather(LIST, 'Anna Müller');
      const [anna] = guests as [Guest];
      await it.assign(party, anna, 'Anna Müller');
      const own = await app.read(anna);
      expect((await app.change(anna, { name: 'Beat Roth', note: 'Hello' })).status).toBe(OK);
      expect(await it.nameOf(party, anna)).toBe('Anna Müller');
      expect((await app.change(anna, { name: 'Beat Roth', status: 'no' })).status).toBe(OK);
      expect((await app.correct(party, anna, { status: 'maybe' })).status).toBe(OK);
      expect(await it.nameOf(party, anna)).toBe('Anna Müller');
      expect(own?.guestName).toBe('Anna Müller');
    });

    test('another name on the list keeps it, too', async () => {
      const { party, guests } = await it.gather(LIST, 'Anna Müller');
      const [anna] = guests as [Guest];
      await it.assign(party, anna, 'Anna Müller');
      const { id, household } = await expected.person(party, 'Anna Müller');
      await expected.edit(party, household.id, 'people', {
        ...{ ...expected.peopleFields(household.people), [`name_${id}`]: 'Ina Müller' }
      });
      expect(await it.nameOf(party, anna)).toBe('Ina Müller');
    });

    test('merging takes the responses of both along, splitting leaves them where they are', async () => {
      const { party, guests } = await it.gather(LIST, 'Anna Müller', 'Beat Roth', 'Tom Weber');
      const [anna, beat, tom] = guests as [Guest, Guest, Guest];
      await it.confirm(party);
      const before = await Promise.all(guests.map(wholeRow));
      const [one, other] = [
        await expected.person(party, 'Beat Roth'),
        await expected.person(party, 'Anna Müller')
      ];
      const merged = await expected.edit(party, one.household.id, 'merge', {
        ...{ state: one.state, other: `${other.household.id}.${other.state}` }
      });
      expect(merged.status).toBe(OK);
      expect(await names(party, [anna, beat])).toEqual([
        ...['Anna Müller + Beat Roth', 'Anna Müller + Beat Roth']
      ]);
      const lea = await expected.person(party, 'Lea Weber');
      const split = await expected.edit(party, lea.household.id, 'split', {
        ...{ state: lea.state, person: lea.id }
      });
      expect(split.status).toBe(OK);
      expect(await it.nameOf(party, tom)).toBe('Tom Weber + Mia');
      // Nothing else of the responses has changed.
      const kept = (await expected.person(party, 'Beat Roth')).household.id;
      const after = await Promise.all(guests.map(wholeRow));
      expect(after).toEqual(
        before.map((row, index) => (index < 2 ? { ...row, household_id: kept } : row))
      );
    });

    test('merging with a form that was seen before is about what counts now', async () => {
      const { party, guests } = await it.gather(LIST, 'Beat Roth');
      const [beat] = guests as [Guest];
      await it.confirm(party);
      const seen = await it.decision(beat);
      const [one, other] = [
        await expected.person(party, 'Beat Roth'),
        await expected.person(party, 'Anna Müller')
      ];
      await expected.edit(party, one.household.id, 'merge', {
        ...{ state: one.state, other: `${other.household.id}.${other.state}` }
      });
      const undone = await it.undo(party, beat, { seen });
      expect(undone.status).toBe(REFUSED);
      expect(await it.nameOf(party, beat)).toBe('Anna Müller + Beat Roth');
    });

    test('removing a household only takes the household away', async () => {
      const { party, guests } = await it.gather(LIST, 'Anna Müller', 'Beat Roth');
      const [anna, beat] = guests as [Guest, Guest];
      await it.confirm(party);
      const before = await wholeRow(anna);
      const { household, state, id } = await expected.person(party, 'Anna Müller');
      for (const target of [`id=${household.id}`, `person=${id}`]) {
        const asked = await app.get(`${expected.base(party)}/remove?${target}`, party.cookie);
        expect(visibleText(asked.body)).toContain('Responses that are assigned');
      }
      const lea = await expected.person(party, 'Lea Weber');
      const other = await app.get(
        ...([`${expected.base(party)}/remove?person=${lea.id}`, party.cookie] as const)
      );
      expect(visibleText(other.body)).not.toContain('Responses that are assigned');
      await expected.remove(party, `id=${household.id}`, state);
      expect(await wholeRow(anna)).toEqual({ ...before, household_id: null });
      expect(await it.nameOf(party, beat)).toBe('Beat Roth');
      expect(await row(party, anna)).toContain('Not assigned to a household yet.');
    });

    test('while a household is removed, its response is only assigned if it is still there', async () => {
      for (let times = 0; times < 5; times++) {
        const { party, guests } = await it.gather(LIST, 'Beat Roth');
        const [beat] = guests as [Guest];
        const { household, state } = await expected.person(party, 'Beat Roth');
        const pairs = await it.certain(party);
        const [removed, ...answers] = await Promise.all([
          expected.remove(party, `id=${household.id}`, state),
          it.send(party, beat, 'assign', { household: `${household.id}.${state}` }, { seen: '' }),
          it.confirm(party, pairs)
        ]);
        expect(removed.status).toBe(OK);
        for (const { status } of answers) expect([OK, REFUSED]).toContain(status);
        expect(await it.decision(beat)).toBe('');
      }
    });

    test('a response that the guest deletes leaves its household open', async () => {
      const { party, guests } = await it.gather(LIST, 'Anna Müller', 'Beat Roth');
      const [anna, beat] = guests as [Guest, Guest];
      await it.confirm(party);
      const isOpen = async (name: string) =>
        (await page(party, '/new')).includes(
          `<option value="${(await expected.person(party, name)).household.id}"`
        );
      expect(await isOpen('Anna Müller')).toBe(false);
      await app.post(`${anna.address}/reply/delete`, { id: anna.id }, anna.cookie);
      await app.takeOut(party, beat);
      expect([await isOpen('Anna Müller'), await isOpen('Beat Roth')]).toEqual([true, true]);
      expect(await expected.list(party)).toHaveLength(4);
      // A form for a response that is gone says so.
      expect(done(await it.assign(party, anna, 'Anna Müller'))).toBe('gone');
      expect(done(await app.get(`${it.base(party)}/assign?id=${anna.id}`, party.cookie))).toBe(
        'gone'
      );
    });
  });

  test('guests notice nothing, and their forms stay as good as before', async () => {
    const { party, guests } = await it.gather(LIST, 'Anna Müller');
    const [anna] = guests as [Guest];
    const read = async () => {
      const own = await app.read(anna);
      if (!own) throw new Error('The response is missing');
      return stateOf(own);
    };
    const paths = ['', '/reply', '/reply/__data.json', '/calendar.ics', '/reply/delete'];
    const see = () =>
      Promise.all(
        paths.map(async (path) => {
          const { body } = await app.get(party.address + path, anna.cookie);
          // New each time, whatever happens.
          return body
            .replace(/nonce="[^"]+"/g, '')
            .replace(/name="token" value="[^"]+"/g, '')
            .replace(/"[\w-]{43}"/g, '');
        })
      );
    const [stored, state, seen] = [await wholeRow(anna), await read(), await see()];
    const event = await app.readEvent(party);
    for (const step of [
      () => it.assign(party, anna, 'Anna Müller'),
      () => it.assign(party, anna, 'Beat Roth'),
      () => it.nobody(party, anna),
      () => it.undo(party, anna),
      () => it.confirm(party)
    ]) {
      expect((await step()).status).toBe(OK);
      const now = await wholeRow(anna);
      expect({ ...now, household_id: null, not_on_list: false }).toEqual(stored);
      expect(await read()).toBe(state);
      expect(await app.readEvent(party)).toEqual(event);
      expect(await see()).toEqual(seen);
    }
    const sent = await app.change(anna, { state, name: 'Anna Müller', note: 'Hello' });
    expect(sent.status).toBe(OK);
    expect(await it.nameOf(party, anna)).toBe('Anna Müller');
  });

  describe('the numbers', () => {
    test('of a response stand beside those of the list when they differ', async () => {
      const party = await expected.inviteWith(LIST);
      const respond = async (fields: Record<string, string>) => {
        const guest = await app.respond(party.address, { name: 'Tom Weber', ...fields });
        await it.assign(party, guest, 'Tom Weber');
        return row(party, guest);
      };
      const family = 'Household: Tom Weber, Lea Weber, Mia (child)';
      expect(await respond({ companion_adults: '1' })).toContain(`${family} 2 of 3 people`);
      expect(await respond({ companion_adults: '1', status: 'maybe' })).toContain('2 of 3 people');
      expect(await respond({ companion_adults: '3' })).toContain('4 people, 3 on your list');
      const same = await respond({ companion_adults: '1', companion_children: '1' });
      expect(same).toContain(family);
      expect(same).not.toMatch(/of 3 people|on your list/);
      const declined = await respond({ status: 'no' });
      expect(declined).toContain(family);
      expect(declined).not.toMatch(/of 3 people|on your list/);
    });

    test('have a hint when a household has several responses that count people', async () => {
      const { party, guests } = await it.gather(LIST, 'Tom Weber', 'Lea Weber', 'Beat Roth');
      const [tom, lea, beat] = guests as [Guest, Guest, Guest];
      const HINT = 'Some people may be counted twice here.';
      const hint = async () => {
        const isShown = visibleText(await page(party)).includes(HINT);
        // The page with the event shows the same numbers. So it says it, too, and leads here.
        const { body } = await app.get(`${party.address}/host`, party.cookie);
        const text = 'twice here: 1 household has several responses';
        expect(visibleText(body).includes(text)).toBe(isShown);
        expect(body.includes('Check among the responses')).toBe(isShown);
        return isShown;
      };
      expect(await hint()).toBe(false);
      await it.confirm(party);
      expect(await hint()).toBe(true);
      const text = visibleText(await page(party, '?status=no'));
      expect(text).toMatch(new RegExp(`${HINT}.*Tom Weber, Lea Weber, Mia \\(child\\) `));
      await app.correct(party, lea, { status: 'maybe' });
      expect(await hint()).toBe(true);
      await app.correct(party, lea, { status: 'no' });
      expect(await hint()).toBe(false);
      await app.correct(party, lea, { status: 'yes' });
      await it.undo(party, tom);
      expect(await hint()).toBe(false);
      expect(await it.nameOf(party, beat)).toBe('Beat Roth');
    });
  });

  describe('an entry of the host for an open household', () => {
    const openPage = async (party: Party, name: string) => {
      const { household } = await expected.person(party, name);
      return page(party, `/new?household=${household.id}`);
    };
    const enter = async (party: Party, name: string, fields: Record<string, string> = {}) =>
      app.enter(party, { household: await it.valueFor(party, name), ...fields });

    test('starts with its names, and is assigned to it', async () => {
      const party = await expected.inviteWith(`${LIST}\nKim (Kind) + Lou (Kind)\nZoë (Kind) + Ina`);
      const form = await openPage(party, 'Tom Weber');
      expect(visibleText(form)).toContain(
        'This entry belongs to: Tom Weber, Lea Weber, Mia (child)'
      );
      expect(form).toMatch(/name="name"[^>]*value="Tom Weber"/);
      expect(form).toMatch(/>Lea Weber<\/textarea>/);
      expect(form).toMatch(/>Mia<\/textarea>/);
      // The host still has to say whether they come.
      expect(form).not.toMatch(/name="status"[^>]* checked/);
      expect(await openPage(party, 'Ina')).toMatch(/name="name"[^>]*value="Ina"/);
      const children = await openPage(party, 'Kim');
      expect(children).toMatch(/name="name"[^>]*value="Kim"/);
      expect(children).toMatch(/<option value="child"[^>]* selected/);

      const key = randomUUID();
      const fields = { name: 'Tom Weber', companion_adults: '1', adult_names: 'Lea Weber' };
      const household = await it.valueFor(party, 'Tom Weber');
      const answers = await Promise.all(
        [1, 2, 3].map(() => app.enter(party, { ...fields, household }, { key }))
      );
      answers.push(await app.enter(party, { ...fields, household }, { key }));
      expect(answers.map(({ status }) => status)).toEqual([OK, OK, OK, OK]);
      const stored = await app.query<{ id: string }>(
        'select id from response where event_id = $1',
        [party.id]
      );
      expect(stored).toHaveLength(1);
      expect(await names(party, stored)).toEqual(['Tom Weber + Lea Weber + Mia']);
      // No longer among those without a response.
      expect(await page(party, '/new')).not.toContain('Tom Weber');
      expect(visibleText(await openPage(party, 'Tom Weber'))).not.toContain('belongs to');
    });

    test('keeps everything when the household has a response by now, or has changed', async () => {
      const { party, guests } = await it.gather(LIST, 'Anna Müller');
      const [anna] = guests as [Guest];
      const typed = { name: 'Typed Name', companion_adults: '1', adult_names: 'Typed Friend' };
      const count = async () =>
        (await app.query('select 1 from response where event_id = $1', [party.id])).length;
      const beat = await expected.person(party, 'Beat Roth');
      const old = await it.valueFor(party, 'Beat Roth');
      await expected.edit(party, beat.household.id, 'add', { state: beat.state, name_new: 'Ina' });
      const gone = await expected.person(party, 'Anna Keller');
      const removed = await it.valueFor(party, 'Anna Keller');
      await expected.remove(party, `id=${gone.household.id}`, gone.state);
      await it.assign(party, anna, 'Anna Müller');
      for (const household of [await it.valueFor(party, 'Anna Müller'), old, removed]) {
        const answer = await app.enter(party, { ...typed, household });
        expect(answer.status).toBe(REFUSED);
        expect(visibleText(answer.body)).toContain('The household you chose has a response by now');
        expect(answer.body).toMatch(/name="name"[^>]*value="Typed Name"/);
        expect(answer.body).toContain('>Typed Friend</textarea>');
        // The next form adds the guest without a household.
        expect(answer.body).not.toContain('name="household"');
        expect(await count()).toBe(1);
      }
      expect((await app.enter(party, typed)).status).toBe(OK);
      expect(await count()).toBe(2);
    });

    test('says when the household in its address can no longer be chosen', async () => {
      const { party, guests } = await it.gather('Anna Müller\nBeat Roth', 'Anna Müller');
      const [id = ''] = (await it.valueFor(party, 'Anna Müller')).split('.');
      const GONE = 'The household you chose has a response by now or is no longer on your list.';
      const text = async (household: string) =>
        visibleText(await page(party, `/new?household=${household}`));
      expect(await text(id)).not.toContain(GONE);
      await it.assign(party, guests[0] as Guest, 'Anna Müller');
      expect(await text(id)).toContain(`${GONE} You can choose another one`);
      expect(await text(randomUUID())).toContain(GONE);
      expect(await text('')).not.toContain(GONE);
      const beat = await app.respond(party.address, { name: 'Beat Roth' });
      await it.assign(party, beat, 'Beat Roth');
      expect(await text(id)).toContain(`${GONE} You can add the guest without`);
    });

    test('with something wrong in it is still about this household', async () => {
      const party = await expected.inviteWith(LIST);
      const answer = await enter(party, 'Beat Roth', { name: ' ' });
      expect(answer.status).toBe(WRONG);
      expect(visibleText(answer.body)).toContain('This entry belongs to: Beat Roth');
      expect(answer.body).toContain(
        `name="household" value="${await it.valueFor(party, 'Beat Roth')}"`
      );
    });

    test('exists once, also when two devices choose the same household', async () => {
      const party = await expected.inviteWith(LIST);
      const answers = await Promise.all(
        ['One', 'Two'].map((name) => enter(party, 'Beat Roth', { name }))
      );
      expect(answers.map(({ status }) => status).sort()).toEqual([OK, REFUSED]);
    });
  });

  describe('the file', () => {
    const file = async (party: Party, language = 'en') => {
      const { body } = await app.get(`${it.base(party)}/export`, party.cookie, language);
      const delimiter = language === 'de' ? ';' : ',';
      return parse(body, { bom: true, record_delimiter: '\r\n', delimiter });
    };

    test('has a column for the household, in the row of the response', async () => {
      const { party, guests } = await it.gather(LIST, 'Tom Weber', 'Somebody');
      await app.change(guests[0] as Guest, { name: 'Tom Weber', companion_adults: '1' });
      await it.confirm(party);
      await it.nobody(party, guests[1] as Guest);
      const rows = await file(party);
      expect(rows.map((cells) => [cells[1], cells.at(-1)])).toEqual([
        ['Name', 'Household on your list'],
        ['Tom Weber', 'Tom Weber, Lea Weber, Mia (child)'],
        ['', ''],
        ['Somebody', '']
      ]);
      const german = await file(party, 'de');
      expect(german.map((cells) => cells.at(-1)).slice(0, 2)).toEqual([
        ...['Haushalt laut Liste', 'Tom Weber, Lea Weber, Mia (Kind)']
      ]);
    });

    test('and all pages are the same as before without a list', async () => {
      const party = await app.invite();
      const guest = await app.respond(party.address, { name: 'Anna Müller' });
      const heading = [
        ...['Response no.', 'Name', 'Companion of', 'Adult or child', 'Coming'],
        ...['After the deadline', 'Not confirmed', 'Added by you', 'Time', 'Note']
      ];
      const see = async () => {
        const pages = [await page(party), await page(party, '/new')];
        return pages
          .map((html) => visibleText(html.slice(html.indexOf('<main'), html.indexOf('</main>'))))
          .join(' ');
      };
      const before = await see();
      expect(before).not.toMatch(/household|your list/i);
      expect((await file(party))[0]).toEqual(heading);
      const opened = await app.get(`${it.base(party)}/assign?id=${guest.id}`, party.cookie);
      expect(opened.headers.location).toBe(it.base(party));
      expect((await it.nobody(party, guest)).status).toBe(REFUSED);

      // The same again once the list is empty, also when a decision is left of it.
      await expected.paste(party, 'Beat Roth');
      expect(await see()).toContain('Not assigned to a household yet.');
      expect((await file(party))[0]).toEqual([...heading, 'Household on your list']);
      await it.nobody(party, guest);
      const { household, state } = await expected.person(party, 'Beat Roth');
      await expected.remove(party, `id=${household.id}`, state);
      expect(await see()).toBe(before);
      expect((await file(party))[0]).toEqual(heading);
      expect((await it.undo(party, guest)).status).toBe(OK);
    });
  });

  test('a decision leads back to the same part of the list', async () => {
    const { party, guests } = await it.gather(LIST, 'Anna');
    const [anna] = guests as [Guest];
    for (const [place, query] of [
      ['&status=yes&page=3', '?status=yes&page=3'],
      ['&page=2&other=https://other.example', '?page=2'],
      ['&status=x&page=-1', ''],
      ['', '']
    ] as const) {
      const answer = await it.assign(party, anna, 'Anna Müller', { place });
      expect(answer.headers.location).toBe(it.base(party) + query);
    }
    expect(await page(party, '?status=yes')).toContain(`assign?id=${anna.id}&amp;status=yes`);
  });

  /** An event with as many names as possible, which all have a beginning in common with the others. */
  const inviteSimilar = async (size: number) => {
    const party = await app.invite();
    const letters = (n: number) =>
      String.fromCharCode(97 + (n % 26), 97 + (Math.floor(n / 26) % 26), 97 + (n % 7));
    const begin = Array.from({ length: size }, (_, k) => `m${String.fromCharCode(97 + k)}a`);
    const stored = Array.from(
      { length: 500 },
      (_, n) => `mü ${begin.map((it) => it + letters(n)).join(' ')}`
    );
    const sent = (n: number) => `mü ${begin.slice(0, -1).join('. ')}. mx${letters(n)}q.`;
    await app.query(
      `with added as (
         insert into household (event_id, position) select $1::uuid, n
         from generate_series(1, 51) n returning id, position
       ), known as (
         insert into invitee (household_id, name, position)
         select id, ($2::text[])[(position - 1) * 10 + n], n
         from added, generate_series(1, 10) n where position <= 50
       )
       insert into invitee (household_id, name, position)
       select id, 'Anna Müller', 1 from added where position = 51`,
      [party.id, stored]
    );
    await app.query(
      `with added as (
         insert into response (event_id, guest_name, status, edit_token_hash)
         select $1::uuid, case when n <= 400 then ($2::text[])[n] else 'Anna Müller' end,
           'yes', $1::text || '-' || n
         from generate_series(1, 499) n returning id
       )
       insert into companion (response_id, is_child, name)
       select id, false, ($3::text[])[(row_number() over ())::int] from added, generate_series(1, 10) n`,
      [
        party.id,
        Array.from({ length: 400 }, (_, n) => sent(n)),
        Array.from({ length: 4990 }, (_, n) => sent(1000 + n))
      ]
    );
    return party;
  };
  /** Whether the app answers while something else happens, and how long that takes at most. */
  const watch = (visit: () => Promise<unknown>) => {
    let longest = 0;
    let isBusy = true;
    const visits = (async () => {
      while (isBusy) {
        const start = performance.now();
        await visit();
        longest = Math.max(longest, performance.now() - start);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    })();
    // Whoever waits for the end learns of an error.
    visits.catch(() => undefined);
    return {
      /** The longest time since the last call. */
      longest: () => {
        const result = longest;
        longest = 0;
        return result;
      },
      end: async () => {
        isBusy = false;
        await visits;
      }
    };
  };
  const visitHealth = async () => expect((await app.get('/healthz')).status).toBe(200);

  test.each([11, 2])(
    'names with %i beginnings that fit to very many others leave room for other requests',
    { timeout: 120_000 },
    async (size) => {
      const party = await inviteSimilar(size);
      const pairs = await it.certain(party);
      expect(pairs.split('_')).toHaveLength(99);
      const others = watch(visitHealth);
      const times: string[] = [];
      const measure = async <Result>(what: string, act: () => Promise<Result>) => {
        others.longest();
        const start = performance.now();
        const result = await act();
        const all = performance.now() - start;
        const longest = others.longest();
        times.push(`${what}: ${Math.round(all)} ms, others wait ${Math.round(longest)} ms`);
        expect(all).toBeLessThan(3_000);
        // A busy computer needs longer than the 200 ms that this should take at most.
        expect(longest).toBeLessThan(600);
        return result;
      };
      await measure('list', () => app.get(it.base(party), party.cookie));
      await measure('certain', () => app.get(`${it.base(party)}/certain`, party.cookie));
      // A guest responds while the names are compared.
      const [answer, late] = await measure('confirm', () =>
        Promise.all([it.confirm(party, pairs), app.respond(party.address, { name: 'Anna Müller' })])
      );
      await others.end();
      console.info(times.join('\n'));
      expect(done(answer)).toBe('assigned');
      expect(late.status).toBe(OK);
      expect(await it.decision(late)).toBe('');
      const assigned = await app.query(
        'select 1 from response where event_id = $1 and household_id is not null',
        [party.id]
      );
      expect(assigned).toHaveLength(99);
    }
  );

  describe('many requests that compare names at the same moment', () => {
    /** More would have to wait for too long. Ordinary hosts never open as many at once. */
    const MOST = 12;
    const TOO_MANY = 503;
    /** The two texts for it: after a page was opened, and after a form was sent. */
    const READ_AGAIN = 'You can load this page again in a moment.';
    const SEND_AGAIN = 'Nothing was saved. Go back and send it again in a moment.';

    test('let guests respond and other hosts read', { timeout: 240_000 }, async () => {
      const party = await inviteSimilar(11);
      const { party: other } = await it.gather(LIST, 'Anna Müller', 'Beat R.');
      const guests = await app.invite();
      const open = (path: string) => app.get(it.base(party) + path, party.cookie);
      const times: string[] = [];
      for (const size of [1, 10, 50, 150]) {
        const respond = watch(async () => {
          expect((await app.respond(guests.address, { name: 'Anna Müller' })).status).toBe(OK);
        });
        const read = watch(() => page(other));
        const start = performance.now();
        const answers = await Promise.all(Array.from({ length: size }, () => open('')));
        const all = performance.now() - start;
        const longest = { guest: respond.longest(), host: read.longest() };
        await Promise.all([respond.end(), read.end()]);
        const shown = answers.filter(({ status }) => status === 200);
        times.push(
          `${size} at once: ${shown.length} shown after ${Math.round(all)} ms, ` +
            `a guest waits ${Math.round(longest.guest)} ms, ` +
            `another host ${Math.round(longest.host)} ms`
        );
        // A busy computer needs longer than the second that these should take at most.
        expect(longest.guest).toBeLessThan(2_000);
        expect(longest.host).toBeLessThan(2_000);
        expect(shown.length).toBeGreaterThanOrEqual(Math.min(size, MOST));
        for (const { status, body } of answers.filter((it) => !shown.includes(it))) {
          expect(status).toBe(TOO_MANY);
          expect(visibleText(body)).toContain(READ_AGAIN);
        }
      }
      console.info(times.join('\n'));
    });

    test('are limited for each event, and have room again afterwards', async () => {
      const party = await inviteSimilar(11);
      const { party: other } = await it.gather(LIST, 'Anna Müller');
      const paths = ['', '/certain', `/assign?id=${await firstOf(party)}`];
      const open = (size: number) =>
        Promise.all(
          Array.from({ length: size }, async (_, n) => {
            const path = paths[n % paths.length] ?? '';
            return (await app.get(it.base(party) + path, party.cookie)).status;
          })
        );
      // As many as there are places. Nobody has to wait for an answer that never comes.
      expect(await open(MOST)).toEqual(Array.from({ length: MOST }, () => 200));
      const [crowd, ...others] = await Promise.all([
        open(60),
        ...Array.from({ length: MOST }, () => page(other))
      ]);
      expect(crowd.filter((status) => status === TOO_MANY).length).toBeGreaterThan(0);
      expect(crowd.every((status) => status === 200 || status === TOO_MANY)).toBe(true);
      expect(others).toHaveLength(MOST);
      expect(await open(MOST)).toEqual(Array.from({ length: MOST }, () => 200));
    });

    test('give their places back when they fail', { timeout: 60_000 }, async () => {
      const { party, guests } = await it.gather(LIST, 'Anna Müller');
      const pairs = await it.certain(party);
      const client = await app.connect();
      try {
        await client.query('begin');
        await client.query('select 1 from event where id = $1 for update', [party.id]);
        // Each of these has a place, and waits for the lock until its time is over.
        const answers = await Promise.all(
          Array.from({ length: MOST + 1 }, () => it.confirm(party, pairs))
        );
        expect(new Set(answers.map(({ status }) => status))).toEqual(new Set([TOO_MANY]));
        const texts = answers.map(({ body }) => visibleText(body));
        expect(texts.filter((text) => text.includes(SEND_AGAIN))).toHaveLength(1);
        // Whatever needs no comparison has no limit.
        expect((await app.get(`${party.address}/host`, party.cookie)).status).toBe(200);
      } finally {
        await client.query('rollback');
        client.release();
      }
      const pages = await Promise.all(Array.from({ length: MOST }, () => page(party)));
      expect(pages).toHaveLength(MOST);
      expect(done(await it.confirm(party, pairs))).toBe('assigned');
      expect(await names(party, guests)).toEqual(['Anna Müller']);
    });

    test('say what was saved, and only ask to send again what was not', async () => {
      const { party, guests } = await it.gather(LIST, 'Anna Müller');
      const [anna] = guests as [Guest];
      const pairs = await it.certain(party);
      const entered = await app.enter(party, { name: 'Rosa Entered' });
      expect(entered.status).toBe(OK);
      const list = entered.headers.location ?? '';
      const client = await app.connect();
      try {
        await client.query('begin');
        await client.query('select 1 from event where id = $1 for update', [party.id]);
        const sent = Array.from({ length: MOST + 1 }, () => it.confirm(party, pairs));
        // The first answer is the one without a place. All others keep theirs while they wait.
        const refused = await Promise.race(sent);
        const [opened, german, form] = await Promise.all([
          app.get(list, party.cookie),
          app.get(list, party.cookie, 'de'),
          // Without a household. So the page with the form has to be shown again.
          it.send(party, anna, 'assign', {}, { seen: '' })
        ]);
        for (const { status } of [refused, opened, german, form]) expect(status).toBe(TOO_MANY);
        for (const { body } of [refused, form]) {
          expect(visibleText(body)).toContain(SEND_AGAIN);
          expect(visibleText(body)).not.toContain(READ_AGAIN);
        }
        const text = visibleText(opened.body);
        expect(text).toContain(READ_AGAIN);
        expect(text).toContain('do not send it again');
        expect(text).not.toContain('Go back');
        expect(visibleText(german.body)).toContain('sende es nicht noch einmal');
        expect(visibleText(german.body)).not.toContain('Geh zurück');
        await Promise.all(sent);
      } finally {
        await client.query('rollback');
        client.release();
      }
      expect(await names(party, guests)).toEqual(['']);
      const stored = await app.query(
        "select 1 from response where event_id = $1 and guest_name = 'Rosa Entered'",
        [party.id]
      );
      expect(stored).toHaveLength(1);
      expect(visibleText(await page(party))).toContain('Rosa Entered');
    });

    test('are limited for all events together', { timeout: 120_000 }, async () => {
      const parties: Party[] = [];
      for (let count = 0; count < 4; count++) parties.push(await inviteSimilar(11));
      // No event has more than its own places.
      const open = async () => {
        const answers = await Promise.all(
          parties.flatMap((party) =>
            Array.from({ length: MOST }, () => app.get(it.base(party), party.cookie))
          )
        );
        return answers.map(({ status }) => status);
      };
      const statuses = await open();
      expect(statuses.filter((status) => status === 200).length).toBeGreaterThanOrEqual(36);
      expect(statuses.filter((status) => status === TOO_MANY).length).toBeGreaterThan(0);
      expect(new Set(statuses)).toEqual(new Set([200, TOO_MANY]));
      expect(await page(parties[3] as Party)).toContain('<main');
    });

    test('have no limit as long as there is nothing to compare', async () => {
      const party = await app.invite();
      const guest = await app.respond(party.address, { name: 'Anna Müller' });
      const open = () => Promise.all(Array.from({ length: MOST * 4 }, () => page(party)));
      expect(await open()).toHaveLength(MOST * 4);
      await expected.paste(party, 'Beat Roth');
      await it.nobody(party, guest);
      expect(await open()).toHaveLength(MOST * 4);
    });
  });

  test(
    '500 responses and 200 households are shown and confirmed in less than a second',
    { timeout: 240_000 },
    async () => {
      const party = await app.invite();
      await app.crowd(party);
      // Every name has the longest text and two spellings. All of them share a word, so that each
      // one is compared with each other one.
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
         update response set guest_name = (select
             chr(97 + (1 + n % 200)::int % 26) || 'oe' || 1 + n % 200 || 'x' || 1 + n % 2 || ' müller ' || repeat('ä', 60)
           from numbered where numbered.id = response.id)
         where event_id = $1`,
        [party.id]
      );
      await app.query(
        `update companion set name = rpad('Müller ' || left(md5(id::text), 12) || ' ', 80, 'ä')
         where response_id in (select id from response where event_id = $1)`,
        [party.id]
      );
      /** The fastest one counts, as in the test for the list without households. */
      const measure = async (what: string, act: () => Promise<{ status: number | undefined }>) => {
        let fastest = Infinity;
        const end = performance.now() + 30_000;
        for (let round = 0; round < 3 || (fastest >= 1000 && performance.now() < end); round++) {
          const start = performance.now();
          expect((await act()).status).toBeLessThan(400);
          fastest = Math.min(fastest, performance.now() - start);
        }
        console.info(`${what}: ${Math.round(fastest)} ms`);
        expect(fastest).toBeLessThan(1000);
      };
      const open = (path: string) => () => app.get(it.base(party) + path, party.cookie);
      const pairs = await it.certain(party);
      expect(pairs.split('_').length).toBeGreaterThan(400);
      await measure('list', open(''));
      await measure('last page', open('?status=yes&page=10'));
      await measure('certain', open('/certain'));
      await measure('one response', open(`/assign?id=${await firstOf(party)}`));
      await measure('confirm', async () => {
        await app.query('update response set household_id = null where event_id = $1', [party.id]);
        const answer = await it.confirm(party, pairs);
        expect(done(answer)).toBe('assigned');
        return answer;
      });
      await measure('list with households', open(''));
      await measure('file', open('/export'));
      const { bytes } = await app.get(it.base(party), party.cookie);
      expect(bytes.length).toBeLessThan(500_000);
    }
  );
});
