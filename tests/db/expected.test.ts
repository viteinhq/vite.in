import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { describe, expect, test } from 'vitest';
import { addHouseholds } from '#lib/server/db/expected.ts';
import type { event } from '#lib/server/db/schema.ts';
import { stateOfPeople } from '#lib/server/expected-state.ts';
import { expectedOf } from '../expected.ts';
import { DAY, inDays, useParty, type Party } from '../party.ts';
import { visibleText } from '../text.ts';
import { POSTGRES_VERSIONS } from './postgres.ts';

// The list of expected guests, with forms that are sent without their pages.

/** The answers of the server: stored, wrong, or not possible as it is now. */
const [OK, WRONG, REFUSED] = [303, 400, 409];
const HOUR = 1 / 24;

const STATES: [string, Partial<typeof event.$inferInsert>, boolean][] = [
  ['a draft', { status: 'draft' }, true],
  ['open', {}, true],
  ['closed', { responsesClosedAt: inDays(-HOUR) }, true],
  ['after the start', { startsAt: inDays(-HOUR) }, true],
  ['cancelled', { status: 'cancelled' }, false],
  ['cancelled after the start', { status: 'cancelled', startsAt: inDays(-HOUR) }, false]
];
const lines = (count: number, line = (index: number) => `Guest ${index}`) =>
  Array.from({ length: count }, (_, index) => line(index + 1)).join('\n');

describe.each(POSTGRES_VERSIONS)('the expected guests on Postgres %i', (version) => {
  const app = useParty(version);
  const it = expectedOf(app);

  const done = ({ headers }: { headers: { 'set-cookie'?: string[] } }) =>
    /host_done=(\w+)/.exec(headers['set-cookie']?.join() ?? '')?.[1];
  const isOn = async (party: Party) => {
    const { status, body } = await app.get(it.base(party), party.cookie);
    expect(status).toBe(OK - 103);
    return body;
  };
  const updatedAt = async (household: string) =>
    (
      await app.query<{ at: string }>(
        'select updated_at::text as at from household where id = $1',
        [household]
      )
    )[0]?.at;

  describe.each(STATES)('of an event that is %s', (_, changes, allowed) => {
    test('are changed only while it takes place, and can always be removed and downloaded', async () => {
      const party = await it.inviteWith('Ada\nBen + Cleo + Dora\nEmil');
      const before = await it.list(party);
      await app.set(party, changes);
      const { id, household, state } = await it.person(party, 'Ben');
      const ada = await it.person(party, 'Ada');
      const fields = it.peopleFields(household.people);
      const answers = [
        await it.paste(party, 'Fritz'),
        await app.post(it.base(party), { key: randomUUID(), household: 'Gil' }, party.cookie),
        await it.edit(party, household.id, 'merge', {
          ...{ state: 'x', other: `${ada.household.id}.${ada.state}` }
        }),
        await it.edit(party, household.id, 'people', { ...fields, [`name_${id}`]: 'Bea' }),
        await it.edit(party, ada.household.id, 'add', { state: ada.state, name_new: 'Ada 2' })
      ];
      expect(answers.map(({ status }) => status)).toEqual(
        allowed ? [OK, OK, REFUSED, OK, OK] : answers.map(() => REFUSED)
      );
      const split = await it.person(party, 'Dora');
      const last = await it.edit(party, household.id, 'split', {
        ...{ state: split.state, person: split.id }
      });
      expect(last.status).toBe(allowed ? OK : REFUSED);
      expect(await it.list(party)).toEqual(
        allowed ? ['Ada + Ada 2', 'Bea + Cleo', 'Dora', 'Emil', 'Fritz', 'Gil'] : before
      );
      // The pages offer the same.
      const page = await isOn(party);
      expect(page.includes('/expected/add"')).toBe(allowed);
      expect(page.includes(`household?id=${household.id}`)).toBe(allowed);
      expect(page.includes(`remove?id=${household.id}`)).toBe(true);
      if (!allowed) {
        for (const path of ['/add', `/household?id=${household.id}`]) {
          const { body } = await app.get(it.base(party) + path, party.cookie);
          expect(body).toContain('The event is cancelled');
          expect(body).not.toContain('<button class="button');
        }
      }

      expect((await it.download(party)).body).toContain(allowed ? 'Bea + Cleo\n' : 'Ben + Cleo');
      const now = await it.person(party, 'Cleo');
      const emil = await it.person(party, 'Emil');
      expect(state).not.toBe(allowed ? now.state : '');
      const removals = [
        await it.remove(party, `person=${now.id}`, now.state),
        await it.remove(party, `id=${emil.household.id}`, emil.state)
      ];
      expect(removals.map(done)).toEqual(['removed', 'removed']);
      expect((await it.list(party)).join()).not.toMatch(/Cleo|Emil/);
      expect((await it.list(party)).length).toBe(before.length - 1 + (allowed ? 3 : 0));
    });
  });

  test('give a draft more time, and change nothing else about any event', async () => {
    const draft = await app.invite({ status: 'draft' });
    const published = await app.invite();
    const old = new Date(Date.now() - 5 * DAY);
    for (const party of [draft, published]) {
      await app.set(party, { updatedAt: old, deleteAfter: inDays(9) });
    }
    const before = await app.readEvent(published);
    const answer = await it.paste(draft, 'Ada + Ben');
    const near = (date: Date, days: number) =>
      Math.abs(date.getTime() - inDays(days).getTime()) < 60_000;
    expect(near((await app.readEvent(draft)).deleteAfter, 14)).toBe(true);
    // The link of the host stays in the browser as long.
    expect(answer.headers['set-cookie']?.join()).toContain('host_token=');
    // The preview leads here, and this page leads back to it.
    const preview = await app.get(`${draft.address}/host/preview`, draft.cookie);
    expect(preview.body).toContain(`${it.base(draft)}"`);
    expect(await isOn(draft)).toContain('To the preview');

    // Every kind of change.
    const ada = await it.person(draft, 'Ada');
    const steps = [
      () =>
        it.edit(draft, ada.household.id, 'people', {
          ...{ ...it.peopleFields(ada.household.people), [`name_${ada.id}`]: 'Ina' }
        }),
      async () => {
        const { household, state } = await it.person(draft, 'Ina');
        return it.edit(draft, household.id, 'add', { state, name_new: 'Cem' });
      },
      async () => {
        const { household, state, id } = await it.person(draft, 'Cem');
        return it.edit(draft, household.id, 'split', { state, person: id });
      },
      async () => {
        const [one, other] = [await it.person(draft, 'Ina'), await it.person(draft, 'Cem')];
        return it.edit(draft, one.household.id, 'merge', {
          ...{ state: one.state, other: `${other.household.id}.${other.state}` }
        });
      },
      async () => {
        const { id, state } = await it.person(draft, 'Cem');
        return it.remove(draft, `person=${id}`, state);
      },
      async () => {
        const { household, state } = await it.person(draft, 'Ina');
        return it.remove(draft, `id=${household.id}`, state);
      }
    ];
    for (const [index, step] of steps.entries()) {
      await app.set(draft, { deleteAfter: inDays(9) });
      expect({ index, status: (await step()).status }).toEqual({ index, status: OK });
      const { deleteAfter } = await app.readEvent(draft);
      expect({ index, isLater: near(deleteAfter, 14) }).toEqual({ index, isLater: true });
    }
    expect(await it.list(draft)).toEqual([]);

    // The file for calendars says when an event was last saved.
    await it.paste(published, 'Ada');
    expect(await app.readEvent(published)).toEqual(before);
  });

  describe('a pasted text', () => {
    test('is shown first, and only saved by the second step', async () => {
      const party = await it.inviteWith('Anna Müller');
      const text = '- Tom + Lea + Mia (Kind)\n\nanna müller\n* <b>Bob</b>\n';
      const key = randomUUID();
      const preview = await it.paste(party, text, { key }, 'preview');
      expect(preview.status).toBe(200);
      const said = visibleText(preview.body);
      expect(said).toContain('Recognized: 3 households, 4 adults, 1 child.');
      expect(said).toMatch(/more than once, in the text or already on your list: anna müller\./);
      expect(said).toContain('Tom, Lea, Mia (child)');
      expect(preview.body).toContain('&lt;b>Bob&lt;/b>');
      expect(preview.body).toContain(`value="${key}"`);
      expect(await it.list(party)).toEqual(['Anna Müller']);

      // Back to the text, with the same key.
      const back = await it.paste(party, text, { key }, 'edit');
      expect(back.body).toContain(
        '>- Tom + Lea + Mia (Kind)\n\nanna müller\n* &lt;b>Bob&lt;/b></textarea>'
      );
      expect(back.body).toContain(`value="${key}"`);
      expect(await it.list(party)).toEqual(['Anna Müller']);

      const saved = await it.paste(party, text, { key });
      expect(saved.headers.location).toBe(it.base(party));
      expect(done(saved)).toBe('added');
      // What is there stays, and stays in front.
      expect(await it.list(party)).toEqual([
        ...['Anna Müller', 'Tom + Lea + Mia*', 'anna müller', '<b>Bob</b>']
      ]);
      const rows = await app.query(
        'select position, entry_line from household where event_id = $1 order by position',
        [party.id]
      );
      expect(rows).toEqual([
        { position: 1, entry_line: 1 },
        { position: 2, entry_line: 1 },
        { position: 3, entry_line: 3 },
        { position: 4, entry_line: 4 }
      ]);
    });

    test('that arrives several times, also at once, is added once', async () => {
      const party = await app.invite();
      const key = randomUUID();
      const text = lines(20);
      const answers = await Promise.all([1, 2, 3, 4].map(() => it.paste(party, text, { key })));
      answers.push(await it.paste(party, text, { key }));
      expect(answers.map(done)).toEqual(answers.map(() => 'added'));
      expect(await it.list(party)).toHaveLength(20);

      // Also after changes, as long as anything of it is left.
      for (const { id, people } of (await it.households(party)).slice(0, 18)) {
        await it.remove(party, `id=${id}`, stateOfPeople(people));
      }
      const { household, id } = await it.person(party, 'Guest 19');
      await it.edit(party, household.id, 'people', {
        ...{ ...it.peopleFields(household.people), [`name_${id}`]: 'Ada' }
      });
      expect(done(await it.paste(party, text, { key }))).toBe('added');
      expect(await it.list(party)).toEqual(['Ada', 'Guest 20']);

      // With another text, the host hears that it was not added.
      const other = await it.paste(party, `${text}\nBen`, { key });
      expect(other.status).toBe(REFUSED);
      expect(visibleText(other.body)).toContain('This form has already added other names');
      expect(other.body).toContain('\nBen</textarea>');
      expect(other.body).not.toContain(key);
      expect(await it.list(party)).toHaveLength(2);

      // The key of one event means nothing for another one.
      const second = await app.invite();
      expect(done(await it.paste(second, text, { key }))).toBe('added');
      expect(await it.list(second)).toHaveLength(20);
    });

    test('is added once, also when its people have moved to other households', async () => {
      const party = await it.inviteWith('Ada');
      const key = randomUUID();
      const text = 'Ben + Bea\nCem';
      expect(done(await it.paste(party, text, { key }))).toBe('added');
      for (const name of ['Ben', 'Cem']) {
        const [ada, other] = [await it.person(party, 'Ada'), await it.person(party, name)];
        await it.edit(party, other.household.id, 'merge', {
          ...{ state: other.state, other: `${ada.household.id}.${ada.state}` }
        });
      }
      const all = ['Ada + Ben + Bea + Cem'];
      expect(await it.list(party)).toEqual(all);
      expect(done(await it.paste(party, text, { key }))).toBe('added');
      expect(await it.list(party)).toEqual(all);

      // One of them in a new household, and nobody else left.
      const bea = await it.person(party, 'Bea');
      await it.edit(party, bea.household.id, 'split', { state: bea.state, person: bea.id });
      const ada = await it.person(party, 'Ada');
      await it.remove(party, `id=${ada.household.id}`, ada.state);
      expect(done(await it.paste(party, text, { key }))).toBe('added');
      expect(await it.list(party)).toEqual(['Bea']);
      // The same names in another form are other people, and so are they in another event.
      expect(done(await it.paste(party, text))).toBe('added');
      expect(await it.list(party)).toEqual(['Bea', 'Ben + Bea', 'Cem']);
      const second = await app.invite();
      expect(done(await it.paste(second, text, { key }))).toBe('added');
      expect(await it.list(second)).toHaveLength(2);
    });

    test('without room names the line that was the first one too many under the lock', async () => {
      const party = await it.inviteWith(lines(199));
      const right = { publicId: party.publicId, token: party.token, retentionDays: 30 };
      const added = [1, 2].map((line) => ({ line, people: [{ name: 'Ada', isChild: false }] }));
      const pool = await app.connect();
      try {
        const outcome = await addHouseholds(drizzle({ client: pool }), right, randomUUID(), added);
        expect(outcome).toMatchObject({
          ...{ result: 'full', problem: { line: 2, problem: 'households', start: 'Ada' } }
        });
      } finally {
        pool.release();
      }
    });

    test.each([
      ['201 households', lines(201), 'Line 201 (“Guest 201”): With this line, your list'],
      ['501 people', lines(51, () => Array(10).fill('a').join('+')), 'Line 51 (“a + a'],
      ['11 people in a household', `Ada\n${Array(11).fill('a').join('+')}`, 'Line 2 (“a+a'],
      ['81 characters', `Ada\n\n- ${'x'.repeat(81)}`, `Line 3 (“${'x'.repeat(40)}…”): A name has`],
      ['a missing name', 'Ada\nBen +', 'Line 2 (“Ben +”): A name is missing'],
      ['a bullet inside', 'Ada\nBen + - Cem', 'Line 2 (“Ben + - Cem”): A name cannot begin'],
      ['nothing', ' \n- \n', 'Enter at least one name'],
      ['far too much text', `Ada\n${' \n'.repeat(60_000)}Ben`, 'too much text']
    ])('with %s names the line, and nothing of it is stored', async (_, text, message) => {
      const party = await app.invite();
      for (const action of ['preview', 'save'] as const) {
        const { status, body } = await it.paste(party, text, {}, action);
        expect(status).toBe(WRONG);
        expect(visibleText(body).replaceAll('&lt;', '<')).toContain(message);
        // The text comes back.
        expect(body).toMatch(/<textarea[^>]*>(- )?[\w]?/);
        expect(await it.list(party)).toEqual([]);
      }
    });

    test('fits up to the limits, together with what is there, also at the same moment', async () => {
      const party = await app.invite();
      const longest = Array(10)
        .fill(`${'🎉'.repeat(80)} (child)`)
        .join(' + ');
      expect(
        (
          await it.paste(
            party,
            lines(50, () => `- ${longest}`)
          )
        ).status
      ).toBe(OK);
      expect((await it.households(party)).flatMap(({ people }) => people)).toHaveLength(500);
      for (const answer of [
        await it.paste(party, 'Ada', {}, 'preview'),
        await it.paste(party, 'Ada'),
        await app.post(it.base(party), { key: randomUUID(), household: 'Ada' }, party.cookie)
      ]) {
        expect(visibleText(answer.body)).toContain('would have more than 500 people');
      }
      expect((await isOn(party)).length).toBeLessThan(600_000);

      const other = await it.inviteWith(lines(195));
      const answers = await Promise.all(
        [1, 2, 3].map((index) =>
          it.paste(
            other,
            lines(3, (line) => `Late ${index} ${line}`)
          )
        )
      );
      expect(answers.map(({ status }) => status).sort()).toEqual([OK, REFUSED, REFUSED]);
      expect(await it.list(other)).toHaveLength(198);
    });
  });

  test('the field for one household reads a line in the same way', async () => {
    const party = await app.invite();
    const key = randomUUID();
    const add = (household: string, sent = key) =>
      app.post(it.base(party), { key: sent, household }, party.cookie);
    expect(done(await add('• Tom + Mia (kind)'))).toBe('added');
    expect(done(await add('• Tom + Mia (kind)'))).toBe('added');
    const used = await add('Ben');
    expect(used.status).toBe(REFUSED);
    expect(used.body).toContain('value="Ben"');
    // One field, one household.
    expect(done(await add('Ada\r\nLovelace', randomUUID()))).toBe('added');
    expect(await it.list(party)).toEqual(['Tom + Mia*', 'Ada Lovelace']);
    for (const [household, message] of [
      ['', 'A name is missing'],
      ['(Kind)', 'A name is missing'],
      ['x'.repeat(81), 'more than 80 characters'],
      [Array(11).fill('a').join('+'), 'at most 10 people']
    ] as const) {
      const { status, body } = await add(household, randomUUID());
      expect(status).toBe(WRONG);
      expect(visibleText(body)).toContain(message);
    }
    expect(await it.list(party)).toHaveLength(2);
  });

  describe('a household', () => {
    test('gets other names and ages, with the same rules as a pasted text', async () => {
      const party = await it.inviteWith('Tom + Mia (Kind)\nBen');
      const { household, id, state } = await it.person(party, 'Tom');
      const mia = household.people[1]?.id ?? '';
      const before = await updatedAt(household.id);
      const fields = it.peopleFields(household.people);
      for (const [name, message] of [
        ['', 'A name is missing'],
        ['(Kind)', 'A name is missing'],
        ['Tom + Lea', 'cannot contain a plus sign'],
        ['- Tom', 'cannot begin with a dash'],
        ['•Tom', 'cannot begin with a dash'],
        ['x'.repeat(81), 'more than 80 characters']
      ] as const) {
        const sent = { ...fields, [`name_${id}`]: name, [`name_${mia}`]: 'Lia' };
        const { status, body } = await it.edit(party, household.id, 'people', sent);
        expect(status).toBe(WRONG);
        expect(visibleText(body)).toContain(message);
        expect(body).toContain('value="Lia"');
        // The form is still about the same state.
        expect(body).toContain(`name="state" value="${state}"`);
      }
      expect(await updatedAt(household.id)).toBe(before);

      // The mark counts more than the field for the age, in both languages.
      const sent = { ...fields, [`name_${id}`]: ' Tim (child) ', [`age_${mia}`]: 'adult' };
      expect(done(await it.edit(party, household.id, 'people', sent))).toBe('changed');
      expect(await it.list(party)).toEqual(['Tim* + Mia', 'Ben']);
      expect(await updatedAt(household.id)).not.toBe(before);
      // The same form once more.
      expect(done(await it.edit(party, household.id, 'people', sent))).toBe('changed');
      expect(await it.list(party)).toEqual(['Tim* + Mia', 'Ben']);
    });

    test('takes in somebody, up to ten and once for each form', async () => {
      const party = await it.inviteWith('Tom\nBen');
      const { household, state } = await it.person(party, 'Tom');
      const before = await updatedAt(household.id);
      const fields = { state, name_new: 'Mia', age_new: 'child' };
      const answers = await Promise.all(
        [1, 2, 3].map(() => it.edit(party, household.id, 'add', fields))
      );
      expect(answers.map(done)).toEqual(['changed', 'changed', 'changed']);
      expect(await it.list(party)).toEqual(['Tom + Mia*', 'Ben']);
      expect(await updatedAt(household.id)).not.toBe(before);
      const wrong = await it.edit(party, household.id, 'add', { state, name_new: '-x' });
      expect(wrong.status).toBe(WRONG);
      for (let index = 3; index <= 11; index++) {
        const { state } = await it.person(party, 'Tom');
        const { status, body } = await it.edit(party, household.id, 'add', {
          ...{ state, name_new: `P${index}` }
        });
        expect(status).toBe(index <= 10 ? OK : REFUSED);
        if (index > 10) expect(visibleText(body)).toContain('A household has at most 10 people');
      }
    });

    test('joins another one, and the older one keeps its place', async () => {
      const party = await it.inviteWith('Ada\nBen + Bea (Kind)\nCleo');
      await it.paste(party, 'Dora + Dan');
      const ada = await it.person(party, 'Ada');
      const merge = async (one: string, other: string) => {
        const [first, second] = [await it.person(party, one), await it.person(party, other)];
        const fields = { state: first.state, other: `${second.household.id}.${second.state}` };
        return { id: first.household.id, fields };
      };
      // From the page of the younger one.
      const { id, fields } = await merge('Dora', 'Ben');
      const ben = await it.person(party, 'Ben');
      const before = await updatedAt(ben.household.id);
      expect(done(await it.edit(party, id, 'merge', fields))).toBe('changed');
      expect(await it.list(party)).toEqual(['Ada', 'Ben + Bea* + Dora + Dan', 'Cleo']);
      expect((await it.person(party, 'Dora')).household.id).toBe(ben.household.id);
      expect(await updatedAt(ben.household.id)).not.toBe(before);
      // The same form once more leads to the same page, and changes nothing.
      expect(done(await it.edit(party, id, 'merge', fields))).toBe('changed');
      expect(await it.list(party)).toHaveLength(3);
      // Of the same age: the one that stands further up.
      const next = await merge('Cleo', 'Ada');
      expect(done(await it.edit(party, next.id, 'merge', next.fields))).toBe('changed');
      expect(await it.list(party)).toEqual(['Ada + Cleo', 'Ben + Bea* + Dora + Dan']);

      // Together too many, whatever the page has offered.
      await it.paste(party, Array.from({ length: 7 }, (_, index) => `E${index}`).join('+'));
      const many = await merge('E0', 'Ben');
      const refused = await it.edit(party, many.id, 'merge', many.fields);
      expect(refused.status).toBe(REFUSED);
      expect(visibleText(refused.body)).toContain('A household has at most 10 people');
      const page = await app.get(`${it.base(party)}/household?id=${many.id}`, party.cookie);
      expect(page.body).toContain(`value="${ada.household.id}.`);
      expect(page.body).not.toContain(`value="${ben.household.id}.`);
      expect(await it.list(party)).toHaveLength(3);
      // Neither nobody nor itself.
      const none = await it.edit(party, many.id, 'merge', { state: 'x' });
      expect(none.status).toBe(WRONG);
      const self = { ...many.fields, other: `${many.id}.${many.fields.state}` };
      expect(done(await it.edit(party, many.id, 'merge', self))).toBe('gone');
      expect(await it.list(party)).toHaveLength(3);
    });

    test('lets somebody go, right behind it', async () => {
      const party = await it.inviteWith('Ada\nBen + Bea (Kind) + Bob\nCleo');
      const bea = await it.person(party, 'Bea');
      const cleo = await it.person(party, 'Cleo');
      const before = [await updatedAt(bea.household.id), await updatedAt(cleo.household.id)];
      const fields = { state: bea.state, person: bea.id };
      for (let time = 1; time <= 2; time++) {
        expect(done(await it.edit(party, bea.household.id, 'split', fields))).toBe('changed');
        expect(await it.list(party)).toEqual(['Ada', 'Ben + Bob', 'Bea*', 'Cleo']);
      }
      expect(await updatedAt(bea.household.id)).not.toBe(before[0]);
      // A new place is no change.
      expect(await updatedAt(cleo.household.id)).toBe(before[1]);

      const full = await it.inviteWith(`Ada + Ben\n${lines(199)}`);
      const ben = await it.person(full, 'Ben');
      const refused = await it.edit(full, ben.household.id, 'split', {
        ...{ state: ben.state, person: ben.id }
      });
      expect(refused.status).toBe(REFUSED);
      expect(visibleText(refused.body)).toContain('already has 200 households');
      expect(await it.list(full)).toHaveLength(200);
    });

    test('goes with its last person, and stays as long as there is one', async () => {
      const party = await it.inviteWith('Ada + Ben + Cleo\nDora');
      const ben = await it.person(party, 'Ben');
      const before = await updatedAt(ben.household.id);
      const page = await app.get(`${it.base(party)}/remove?person=${ben.id}`, party.cookie);
      expect(visibleText(page.body)).toContain('Still in the household: Ada, Cleo');
      expect(await it.list(party)).toHaveLength(2);
      for (let time = 1; time <= 2; time++) {
        // The second time, there is nothing left to remove.
        const answer = await it.remove(party, `person=${ben.id}`, ben.state);
        expect(done(answer)).toBe(time === 1 ? 'removed' : 'gone');
        expect(await it.list(party)).toEqual(['Ada + Cleo', 'Dora']);
      }
      expect(await updatedAt(ben.household.id)).not.toBe(before);
      const dora = await it.person(party, 'Dora');
      expect(done(await it.remove(party, `person=${dora.id}`, dora.state))).toBe('removed');
      const ada = await it.person(party, 'Ada');
      expect(done(await it.remove(party, `id=${ada.household.id}`, ada.state))).toBe('removed');
      const left = await app.query('select 1 from household where event_id = $1', [party.id]);
      expect(left).toHaveLength(0);
      const gone = await app.get(
        `${it.base(party)}/household?id=${ada.household.id}`,
        party.cookie
      );
      expect({ status: gone.status, done: done(gone) }).toEqual({ status: OK, done: 'gone' });
      const again = await it.remove(party, `id=${ada.household.id}`, ada.state);
      expect(done(again)).toBe('gone');
      const list = await app.get(it.base(party), `${party.cookie}; host_done=gone`);
      expect(visibleText(list.body)).toContain(
        'This entry no longer exists. Perhaps it was removed already, or changed on another device.'
      );
    });
  });

  describe('what a host has typed', () => {
    const unsaved = ({ body }: { body: string }) =>
      /<textarea[^>]*\breadonly[^>]*>([^<]*)<\/textarea>/.exec(body)?.[1];

    test('can be copied when the event was cancelled meanwhile', async () => {
      const party = await it.inviteWith('Ada + Mia (Kind)');
      const { household, id, state } = await it.person(party, 'Ada');
      await app.set(party, { status: 'cancelled' });
      const text = '- Ben + Cleo (Kind)\n\nDora +';
      const names = { ...it.peopleFields(household.people), [`name_${id}`]: 'Ina' };
      for (const [answer, kept] of [
        [await it.paste(party, text, {}, 'preview'), text],
        [await it.paste(party, text, {}, 'edit'), text],
        [await it.paste(party, text), text],
        [await it.paste(party, 'Ben'), 'Ben'],
        [
          await app.post(
            it.base(party),
            { key: randomUUID(), household: 'Ben + Bo' },
            party.cookie
          ),
          'Ben + Bo'
        ],
        [await it.edit(party, household.id, 'people', names), 'Ina + Mia (child)'],
        [
          await it.edit(party, household.id, 'add', { state, name_new: 'Lou', age_new: 'child' }),
          'Lou (child)'
        ]
      ] as const) {
        expect(answer.status).toBe(REFUSED);
        const said = visibleText(answer.body);
        expect(said).toContain('The event is cancelled');
        // True as well when the same form was stored before.
        expect(said).toContain('Your input This form has changed nothing now.');
        expect(unsaved(answer)).toBe(kept);
      }
      // Also when the names need a correction.
      for (const household of ['Ben + + Bo', 'x'.repeat(81), Array(11).fill('a').join(' + ')]) {
        const sent = { key: randomUUID(), household };
        const answer = await app.post(it.base(party), sent, party.cookie);
        expect({ household, status: answer.status }).toEqual({ household, status: REFUSED });
        expect(visibleText(answer.body)).toContain('The event is cancelled');
        expect(unsaved(answer)).toBe(household);
      }
      expect(await it.list(party)).toEqual(['Ada + Mia*']);
      // Nothing was typed here.
      const split = await it.edit(party, household.id, 'split', { state, person: id });
      expect(unsaved(split)).toBeUndefined();
    });

    test('can be copied when the household no longer exists', async () => {
      const party = await it.inviteWith('Ada + Mia (Kind)\nBen');
      const { household, id, state } = await it.person(party, 'Ada');
      await it.remove(party, `id=${household.id}`, state);
      const names = { ...it.peopleFields(household.people), [`name_${id}`]: 'Ina' };
      for (const [answer, kept] of [
        [await it.edit(party, household.id, 'people', names), 'Ina + Mia (child)'],
        [await it.edit(party, household.id, 'add', { state, name_new: 'Lou' }), 'Lou'],
        // Also when a name needs a correction.
        [await it.edit(party, household.id, 'add', { state, name_new: '- Lou' }), '- Lou']
      ] as const) {
        expect([WRONG, REFUSED]).toContain(answer.status);
        expect(visibleText(answer.body)).toContain('This entry no longer exists.');
        expect(unsaved(answer)).toBe(kept);
      }
      expect(await it.list(party)).toEqual(['Ben']);
    });
  });

  describe('two devices', () => {
    test('hear that an entry is gone, and keep the people who have moved', async () => {
      const party = await it.inviteWith('Ada\nCem');
      const [ada, cem] = [await it.person(party, 'Ada'), await it.person(party, 'Cem')];
      const merged = await it.edit(party, ada.household.id, 'merge', {
        ...{ state: ada.state, other: `${cem.household.id}.${cem.state}` }
      });
      expect(done(merged)).toBe('changed');
      expect(done(await it.remove(party, `id=${cem.household.id}`, cem.state))).toBe('gone');
      expect(await it.list(party)).toEqual(['Ada + Cem']);
      // The person is somewhere else now, which the page shows first.
      expect((await it.remove(party, `person=${cem.id}`, cem.state)).status).toBe(REFUSED);
      expect(await it.list(party)).toEqual(['Ada + Cem']);
    });

    /** Every form, as opened for the households of Ada and of Cem. */
    const formsOf = async (party: Party) => {
      const [ada, cem] = [await it.person(party, 'Ada'), await it.person(party, 'Cem')];
      const { id } = ada.household;
      const other = `${cem.household.id}.${cem.state}`;
      const { people } = ada.household;
      return {
        people: () =>
          it.edit(party, id, 'people', {
            ...{ ...it.peopleFields(people), [`name_${ada.id}`]: 'My Ada' }
          }),
        add: () => it.edit(party, id, 'add', { state: ada.state, name_new: 'My Dan' }),
        merge: () => it.edit(party, id, 'merge', { state: ada.state, other }),
        split: () => it.edit(party, id, 'split', { state: ada.state, person: ada.id }),
        'remove person': () => it.remove(party, `person=${ada.id}`, ada.state),
        'remove household': () => it.remove(party, `id=${id}`, ada.state)
      };
    };
    type Form = keyof Awaited<ReturnType<typeof formsOf>>;
    const FORMS: Form[] = ['people', 'add', 'merge', 'split', 'remove person', 'remove household'];

    test.each(FORMS)('see what has changed before they %s', async (form) => {
      const party = await it.inviteWith('Ada + Ben\nCem');
      const mine = await formsOf(party);
      // The other device renames Ben.
      const ben = await it.person(party, 'Ben');
      await it.edit(party, ben.household.id, 'people', {
        ...{ ...it.peopleFields(ben.household.people), [`name_${ben.id}`]: 'Their Ben' }
      });
      const before = await it.list(party);
      const { status, body } = await mine[form]();
      expect(status).toBe(REFUSED);
      const said = visibleText(body);
      expect(said).toContain('This entry has changed in the meantime.');
      if (!form.startsWith('remove')) {
        expect(said).toContain('Compare all fields with what is saved now');
      }
      expect(said).toContain(form === 'remove person' ? 'household: Their Ben' : 'Ada, Their Ben');
      expect(await it.list(party)).toEqual(before);
      // The input stays, and the form is about the new state.
      if (form === 'people') expect(body).toContain('value="My Ada"');
      if (form === 'add') expect(body).toContain('value="My Dan"');
      if (form === 'merge') expect(body).toMatch(/value="[\w.-]+" [^>]*selected[^>]*>Cem/);
      const now = await it.person(party, 'Ada');
      expect(body).toContain(`name="state" value="${now.state}"`);
      // So sending it again is a decision.
      const again = await (await formsOf(party))[form]();
      expect(again.status).toBe(OK);
    });

    test('see the change of the other household, too', async () => {
      const party = await it.inviteWith('Ada\nCem');
      const mine = await formsOf(party);
      const cem = await it.person(party, 'Cem');
      await it.edit(party, cem.household.id, 'add', { state: cem.state, name_new: 'Cleo' });
      const { status } = await mine.merge();
      expect(status).toBe(REFUSED);
      expect(await it.list(party)).toEqual(['Ada', 'Cem + Cleo']);
    });

    test('at the same moment: exactly one change is stored', async () => {
      for (let round = 0; round < 5; round++) {
        const party = await it.inviteWith('Ada + Ben\nCem');
        const mine = await formsOf(party);
        const ada = await it.person(party, 'Ada');
        const theirs = () =>
          it.edit(party, ada.household.id, 'people', {
            ...{ ...it.peopleFields(ada.household.people), [`name_${ada.id}`]: 'Their Ada' }
          });
        const answers = await Promise.all([mine.people(), theirs()]);
        expect(answers.map(({ status }) => status).sort()).toEqual([OK, REFUSED]);
        const stored = (await it.list(party))[0];
        expect(stored).toBe(answers[0].status === OK ? 'My Ada + Ben' : 'Their Ada + Ben');
      }
    });

    test('never change what they have not named a state for', async () => {
      const party = await it.inviteWith('Ada + Ben\nCem');
      const { household, id } = await it.person(party, 'Ada');
      const without = { ...it.peopleFields(household.people), [`name_${id}`]: 'X' };
      delete without.state;
      const some = { state: stateOfPeople(household.people), [`name_${id}`]: 'X' };
      for (const fields of [without, some]) {
        expect((await it.edit(party, household.id, 'people', fields)).status).toBe(REFUSED);
      }
      expect((await it.remove(party, `id=${household.id}`, '')).status).toBe(REFUSED);
      expect(await it.list(party)).toEqual(['Ada + Ben', 'Cem']);
    });
  });

  describe('the downloaded list', () => {
    test.each([
      ['de-CH', 'en-GB', '(Kind)'],
      ['en-GB', 'de-CH', '(child)']
    ])('of an event in %s is the same list in another one', async (locale, other, mark) => {
      const text = [
        '- Tom Müller + Zoë (child) + Mia (Kind)',
        ...['Kind', '1. Anna', '(x) y', '李小龙', '👩‍👧 ❤️', 'Mu\u0308ller', 'a  b', '=1+1 (Kind)'],
        ...['"Ada"; <i>', "O'Neill", 'x'.repeat(80)]
      ].join('\n');
      const party = await it.inviteWith(text, { locale });
      const file = await it.download(party, 'de');
      expect(file.headers).toMatchObject({
        'content-type': 'text/plain; charset=utf-8',
        'content-disposition': 'attachment; filename="erwartete-gaeste.txt"',
        ...{ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
      });
      // In the language of the event and not of the host.
      expect(file.body).toContain(`Tom Müller + Zoë ${mark} + Mia ${mark}\n`);
      const copy = await app.invite({ locale: other });
      expect((await it.paste(copy, file.body)).status).toBe(OK);
      expect(await it.list(copy)).toEqual(await it.list(party));
      expect((await it.list(copy))[0]).toBe('Tom Müller + Zoë* + Mia*');
      expect(await it.list(copy)).toHaveLength(12);
    });

    test('exists for an empty list', async () => {
      const party = await app.invite();
      expect(await it.download(party)).toMatchObject({ status: 200, body: '' });
      const page = await isOn(party);
      expect(page).toContain('Nobody is on the list yet');
      expect(page).not.toContain('/export"');
    });
  });
});
