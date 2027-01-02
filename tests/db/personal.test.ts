import { describe, expect, test } from 'vitest';
import type { event } from '#lib/server/db/schema.ts';
import { hashToken, newToken } from '#lib/server/token.ts';
import { answersTo, inDays, useParty, type Party } from '../party.ts';
import { personalOf, type Link } from '../personal.ts';
import { visibleText } from '../text.ts';
import { POSTGRES_VERSIONS } from './postgres.ts';

// Personal links of specification 2.4. Every form is sent without its page, so what the app allows
// depends on nothing but the rights and the state of the event.

const HOUR = 1 / 24;
const ENDED = 'This personal link is no longer valid';
const FAMILY = 'Anna + Ben + Nele (child)';

describe.each(POSTGRES_VERSIONS)('personal links on Postgres %i', (version) => {
  const app = useParty(version);
  const it = personalOf(app);
  const { expected, assignments } = it;
  const statusOf = async (answer: Promise<{ status: number | undefined }>) => (await answer).status;

  describe('what is possible when', () => {
    type Changes = Partial<typeof event.$inferInsert>;
    const STATES = {
      draft: () => ({ status: 'draft' }),
      open: () => ({}),
      closed: () => ({ responsesClosedAt: inDays(-HOUR) }),
      'after the start': () => ({ startsAt: inDays(-HOUR) }),
      cancelled: () => ({ status: 'cancelled' }),
      // The cancellation comes first.
      'cancelled, after the start': () => ({ status: 'cancelled', startsAt: inDays(-HOUR) }),
      'cancelled while closed': () => ({ status: 'cancelled', responsesClosedAt: inDays(-HOUR) })
    } satisfies Record<string, () => Changes>;
    type State = keyof typeof STATES;

    interface Case {
      party: Party;
      link: Link;
    }
    interface Action {
      do: (it: Case) => Promise<number | undefined>;
      isDone: (it: Case) => Promise<boolean>;
      /** With which status the app does it, and with which ones it refuses. */
      status: [done: number, ...refused: number[]];
    }
    let shown: number | undefined;
    const ACTIONS: Record<string, Action> = {
      'the host creates a link': {
        do: ({ party }) => statusOf(it.send(party, 'Anna')),
        isDone: async ({ party }) => (await it.validLinks(party)) === 2,
        status: [200, 409]
      },
      'the host revokes the links of a household': {
        do: ({ party }) => statusOf(it.revoke(party, 'Anna')),
        isDone: async ({ party }) => (await it.validLinks(party)) === 0,
        status: [303]
      },
      'the host revokes all links': {
        do: ({ party }) => statusOf(it.revokeAll(party)),
        isDone: async ({ party }) => (await it.validLinks(party)) === 0,
        status: [303]
      },
      'the host lets people only view the open invitation': {
        do: ({ party }) => statusOf(it.restrict(party)),
        isDone: async ({ party }) => !(await app.readEvent(party)).openReplies,
        // The page explains it after going back to it.
        status: [303, 303]
      },
      'somebody opens the personal link': {
        do: async ({ link }) => (shown = (await app.get(`/p/${link.token}`)).status),
        isDone: () => Promise.resolve(shown === 303),
        status: [303, 404]
      },
      'somebody opens the page of the household': {
        do: async ({ link }) => (shown = (await it.open(link)).status),
        isDone: () => Promise.resolve(shown === 200),
        status: [200, 303]
      },
      'a household responds': {
        do: async ({ party, link }) => (await it.respond(party, link, ['Anna'])).status,
        isDone: async ({ party }) => (await it.responses(party)).length === 1,
        status: [303, 403, 409]
      }
    };
    const only = (...states: State[]) => states;
    const always = Object.keys(STATES) as State[];
    const published = always.filter((state) => state !== 'draft');
    const TABLE: Record<string, State[]> = {
      'the host creates a link': only('open', 'closed'),
      'the host revokes the links of a household': always,
      'the host revokes all links': always,
      'the host lets people only view the open invitation': only('draft', 'open', 'closed'),
      'somebody opens the personal link': published,
      'somebody opens the page of the household': published,
      'a household responds': only('open')
    };
    const cells = Object.entries(TABLE).flatMap(([action, allowed]) =>
      always.map((state) => [action, state, allowed.includes(state)] as const)
    );

    test.each(cells)('%s, %s: %s', async (name, state, isAllowed) => {
      const party = await expected.inviteWith(FAMILY);
      const link = await it.put(party, 'Anna');
      await app.set(party, STATES[state]());
      const action = ACTIONS[name];
      if (!action) throw new Error('The action is missing');
      shown = undefined;
      const [done, ...refused] = action.status;
      expect(await action.isDone({ party, link })).toBe(false);
      const status = await action.do({ party, link });
      expect(await action.isDone({ party, link })).toBe(isAllowed);
      if (isAllowed) expect(status).toBe(done);
      else expect(refused).toContain(status);
    });

    test.each(Object.keys(STATES) as State[])('the pages offer exactly that: %s', async (state) => {
      const party = await expected.inviteWith(FAMILY);
      const link = await it.put(party, 'Anna');
      await app.set(party, STATES[state]());
      const id = await it.idOf(party, 'Anna');
      const all = (await app.get(it.base(party), party.cookie)).body;
      const one = (await app.get(`${it.base(party)}/household?id=${id}`, party.cookie)).body;
      const own = (await it.open(link)).body;
      const isAllowed = (action: string) => TABLE[action]?.includes(state);
      expect(one.includes('?/create')).toBe(isAllowed('the host creates a link'));
      expect(all.includes('/host/personal/export"')).toBe(isAllowed('the host creates a link'));
      expect(one.includes('?/revoke')).toBe(true);
      // A draft cannot have a link, unless a test has put it there.
      expect(all.includes('?/revoke')).toBe(state !== 'draft');
      expect(all.includes('?/restrict')).toBe(
        isAllowed('the host lets people only view the open invitation')
      );
      expect(own.includes('name="person"')).toBe(isAllowed('a household responds'));
    });
  });

  describe('who may do what with the response of a household', () => {
    const NOTE = 'Note of the household';
    // No token, ID or nonce contains a space, so a full name is only found where the page names it.
    const LIST = 'Anna + Ben Muster + Nele Muster (child)\nZoe Muster + Yan Muster';
    /** Two households have responded over their links, and the host has assigned a third response. */
    const setUp = async () => {
      const party = await app.invite({}, [{ type: 'diet' }]);
      await expected.paste(party, LIST);
      const link = await it.create(party, 'Anna');
      const diet = answersTo(party.questions, 'No nuts, thanks');
      const first = await it.respond(party, link, ['Anna', 'Ben Muster'], { note: NOTE, ...diet });
      expect(first.status).toBe(303);
      const otherLink = await it.create(party, 'Zoe Muster');
      const other = await it.respond(party, otherLink, ['Zoe Muster'], {
        note: 'Note of Zoe Muster'
      });
      const assigned = await app.respond(party.address, {
        name: 'Carla Muster',
        note: 'Note of Carla Muster'
      });
      expect(await statusOf(assignments.assign(party, assigned, 'Anna'))).toBe(303);
      const cookies = {
        'the personal link': link.cookie,
        'the response link': first.cookie,
        'the host': party.cookie,
        'the open link': ''
      };
      return { party, link, first, otherLink, other, assigned, cookies };
    };
    type Setting = Awaited<ReturnType<typeof setUp>>;
    type Who = keyof Setting['cookies'];
    const WHO: Who[] = ['the personal link', 'the response link', 'the host', 'the open link'];
    const PAGES = [
      ...['', '/reply', '/reply/confirm', '/reply/delete', '/reply/deleted'],
      ...['/personal', '/personal/reply', '/personal/reply/delete', '/personal/reply/deleted'],
      ...['/host', '/host/guests', '/host/guests/answers', '/host/expected', '/host/personal'],
      ...['/host/missing']
    ];
    /** Everything that somebody can read, on all pages and in their data. */
    const readAll = async ({ party, cookies }: Setting, who: Who, pages = PAGES) => {
      const household = `/host/personal/household?id=${await it.idOf(party, 'Anna')}`;
      const question = `/host/guests/answers?id=${party.questions[0]?.id}`;
      const texts = [];
      for (const page of [...pages, ...(pages === PAGES ? [household, question] : [])]) {
        const [path, query] = page.split('?');
        const end = query ? `?${query}` : '';
        for (const address of [page, `${path}/__data.json${end}`]) {
          const { status, body } = await app.get(party.address + address, cookies[who]);
          if (status === 200) texts.push(body);
        }
      }
      return texts.join('\n');
    };
    const PERSONAL = {
      change: ({ party, first }: Setting, cookie: string) =>
        it.change(party, { ...it.linkOf(party, ''), cookie }, first.id, ['Anna'], {
          status: 'maybe'
        }),
      confirm: ({ party, first }: Setting, cookie: string) =>
        it.confirm(party, { cookie }, first.id),
      delete: ({ party, first }: Setting, cookie: string) =>
        it.withdraw(party, { cookie }, first.id)
    };
    const OWN = {
      change: ({ first }: Setting, cookie: string) =>
        app.change({ ...first, cookie }, { name: 'Anna', status: 'maybe' }),
      confirm: ({ first }: Setting, cookie: string) => app.confirm({ ...first, cookie }),
      delete: ({ first }: Setting, cookie: string) =>
        app.post(`${first.address}/reply/delete`, { id: first.id }, cookie)
    };
    const AS_HOST = {
      change: ({ party, first }: Setting, cookie: string) =>
        app.correct(party, first, { name: 'Anna', status: 'maybe' }, { cookie }),
      confirm: ({ party, first }: Setting, cookie: string) => app.vouch(party, first, {}, cookie),
      delete: ({ party, first }: Setting, cookie: string) => app.takeOut(party, first, cookie)
    };
    const FORMS = [PERSONAL, OWN, AS_HOST];

    test.each([
      ['the personal link', true],
      ['the response link', false],
      ['the host', true],
      ['the open link', false]
    ] as const)('%s sees the names of the household on the list: %s', async (who, sees) => {
      expect((await readAll(await setUp(), who)).includes('Nele Muster')).toBe(sees);
    });

    test.each(WHO)('the whole response, seen with %s', async (who) => {
      const setting = await setUp();
      const texts = await readAll(setting, who);
      for (const part of ['Ben Muster', NOTE, 'No nuts, thanks']) {
        expect(texts.includes(part)).toBe(who !== 'the open link');
      }
    });

    test.each(WHO)('changing it and confirming the date with %s', async (who) => {
      const setting = await setUp();
      const { party, first, cookies } = setting;
      const isChanged = async () => (await app.read(first))?.status === 'maybe';
      const isConfirmed = async () =>
        (
          await app.query(
            `select 1 from response join event on event.id = event_id
             where response.id = $1 and confirmed_at > rescheduled_at`,
            [first.id]
          )
        ).length === 1;
      const mine = WHO.indexOf(who);
      for (const [index, forms] of FORMS.entries()) {
        await app.query('update event set rescheduled_at = clock_timestamp() where id = $1', [
          party.id
        ]);
        expect(await isConfirmed()).toBe(false);
        const confirmed = await forms.confirm(setting, cookies[who]);
        expect([confirmed.status === 303, await isConfirmed()]).toEqual([
          ...[index === mine, index === mine]
        ]);
        const changed = await forms.change(setting, cookies[who]);
        expect([changed.status === 303, await isChanged()]).toEqual([
          ...[index === mine, index === mine]
        ]);
        await app.query("update response set status = 'yes' where id = $1", [first.id]);
      }
    });

    test.each(WHO)('deleting it with %s', async (who) => {
      const setting = await setUp();
      const mine = WHO.indexOf(who);
      for (const [index, forms] of FORMS.entries()) {
        if (index !== mine) await forms.delete(setting, setting.cookies[who]);
        expect(await app.read(setting.first)).toBeDefined();
      }
      if (mine < FORMS.length) {
        await FORMS[mine]?.delete(setting, setting.cookies[who]);
        expect(await app.read(setting.first)).toBeUndefined();
      }
      expect(await app.read(setting.other)).toBeDefined();
      expect(await app.read(setting.assigned)).toBeDefined();
    });

    test.each([
      ['the personal link', false],
      ['the response link', true],
      ['the host', false],
      ['the open link', false]
    ] as const)('%s sees the link of whoever responded first: %s', async (who, sees) => {
      const setting = await setUp();
      const texts = await readAll(setting, who);
      expect(texts.includes(setting.first.token)).toBe(sees);
      expect(texts.includes(hashToken(setting.first.token))).toBe(false);
    });

    test('to which household it belongs, only the household itself and the host see', async () => {
      const setting = await setUp();
      const { party, link, first } = setting;
      const own = visibleText((await it.open(link)).body);
      expect(own).toContain('Hello Anna, Ben Muster and Nele Muster');
      const answer = await readAll(setting, 'the response link', ['/reply', '']);
      expect(answer).not.toMatch(/Nele Muster|Hello Anna/);
      expect(answer.includes(await it.idOf(party, 'Anna'))).toBe(false);
      const list = visibleText((await app.get(`${party.address}/host/guests`, party.cookie)).body);
      expect(list).toContain('Over the personal link of: Anna, Ben Muster, Nele Muster (child)');
      expect((await readAll(setting, 'the open link')).includes(first.id)).toBe(false);
    });

    test.each(WHO)('other households and responses, seen with %s', async (who) => {
      const setting = await setUp();
      const { party, other, otherLink, assigned, cookies } = setting;
      const texts = await readAll(setting, who);
      expect(/(Zoe|Yan|Carla) Muster/.test(texts)).toBe(who === 'the host');
      if (who === 'the host') return;
      // The right ID of another response in the form gives no access to it.
      const cookie = cookies[who];
      for (const { id } of [other, assigned]) {
        const form = { ...otherLink, cookie };
        await it.change(party, form, id, ['Zoe Muster'], { note: 'New' });
        await it.change(party, form, id, ['Anna'], { note: 'New' });
        await it.confirm(party, form, id);
        await it.withdraw(party, form, id);
        for (const page of ['/reply', '/reply/confirm', '/reply/delete']) {
          await app.post(party.address + page, { id, name: 'Eve', status: 'no' }, cookie);
        }
      }
      expect((await app.read(other))?.note).toBe('Note of Zoe Muster');
      expect((await app.read(assigned))?.note).toBe('Note of Carla Muster');
      expect(await it.responses(party)).toHaveLength(3);
    });

    test('a response that only the host has assigned stays closed to the personal link', async () => {
      const party = await expected.inviteWith(FAMILY);
      const link = await it.create(party, 'Anna');
      const assigned = await app.respond(party.address, {
        name: 'Carla Muster',
        note: 'Note of Carla Muster'
      });
      expect(await statusOf(assignments.assign(party, assigned, 'Anna'))).toBe(303);
      const before = await it.responses(party);
      expect(before).toMatchObject([{ id: assigned.id, viaHouseholdId: null }]);

      // Not visible: the page only says that there is one.
      for (const path of ['', '/__data.json', '/reply', '/reply/delete', '/reply/__data.json']) {
        const { body } = await it.open(link, path);
        expect(body).not.toMatch(/Carla Muster/);
        expect(body).not.toContain(assigned.id);
      }
      expect(visibleText((await it.open(link)).body)).toContain(
        'The host already has a response for you.'
      );
      for (const path of ['/reply', '/reply/delete']) {
        const { status, headers } = await it.open(link, path);
        expect([status, headers.location]).toEqual([303, `${party.address}/personal`]);
      }
      // Not changeable and not deletable, whatever the form says.
      for (const answer of [
        await it.change(party, link, assigned.id, ['Anna'], { note: 'New' }),
        await it.confirm(party, link, assigned.id),
        await it.withdraw(party, link, assigned.id)
      ]) {
        expect(answer.status).toBe(404);
        expect(answer.body).not.toContain('Carla Muster');
      }
      expect(await it.responses(party)).toEqual(before);
      // The household can respond, and its response stands beside the other one.
      expect((await it.respond(party, link, ['Ben'])).status).toBe(303);
      expect((await app.read(assigned))?.note).toBe('Note of Carla Muster');
      expect(await it.responses(party)).toHaveLength(2);
    });

    test.each(WHO)('creating and revoking links, and only viewing, with %s', async (who) => {
      const { party, cookies } = await setUp();
      const cookie = cookies[who];
      const isHost = who === 'the host';
      const before = await it.validLinks(party);
      const send = [
        () => it.send(party, 'Anna', { cookie }),
        () => it.restrict(party, cookie),
        () => it.revoke(party, 'Anna', cookie),
        () => it.reopen(party, cookie),
        () => it.revokeAll(party, cookie),
        () => app.post(`${it.base(party)}/export`, { key: newToken(), state: '' }, cookie)
      ];
      const statuses = [];
      for (const form of send) statuses.push((await form()).status);
      expect(statuses).toEqual(
        isHost ? [200, 303, 303, 303, 303, 303] : Array.from(send, () => 404)
      );
      expect(await it.validLinks(party)).toBe(isHost ? 0 : before);
      for (const page of ['', '/household?id=x']) {
        if (isHost) continue;
        expect(await statusOf(app.get(it.base(party) + page, cookie))).toBe(404);
      }
    });
  });

  describe('the one response of a household', () => {
    test('two people who respond at once store one, and the second one learns it', async () => {
      const party = await app.invite({}, [{ type: 'diet' }]);
      await expected.paste(party, FAMILY);
      const diet = answersTo(party.questions, 'No nuts, thanks');
      const [one, two] = [await it.create(party, 'Anna'), await it.create(party, 'Anna')];
      for (let round = 0; round < 5; round++) {
        const answers = await Promise.all([
          it.respond(party, one, ['Anna'], { note: 'From Anna', ...diet }),
          it.respond(party, two, ['Ben'], { note: 'From Ben', ...diet })
        ]);
        expect(answers.map(({ status }) => status).sort()).toEqual([303, 409]);
        const [stored, ...others] = await it.responses(party);
        expect(others).toEqual([]);
        const [won, lost] = answers.toSorted((a, b) => Number(a.status) - Number(b.status));
        expect(stored?.id).toBe(won?.id);
        const text = visibleText(lost?.answer.body ?? '');
        expect(text).toContain('Somebody else with this personal link has responded');
        // It sees what is stored now, with its people and its note.
        expect(text).toContain(`From ${stored?.name}`);
        expect(lost?.answer.body).toContain('No nuts, thanks');
        // What was entered is still there, and the form is about the response that exists.
        const own = stored?.name === 'Anna' ? 'From Ben' : 'From Anna';
        expect(lost?.answer.body).toContain(`>${own}</textarea>`);
        expect(lost?.answer.body).toContain(`name="id" value="${stored?.id}"`);
        expect(lost?.answer.headers['set-cookie']).toBeUndefined();
        await it.withdraw(party, one, stored?.id ?? '');
      }
    });

    describe('a form that was open while somebody else has responded', () => {
      const ANSWERED = 'Somebody else with this personal link has responded';
      const open = async () => {
        const party = await app.invite({}, [{ required: true }]);
        await expected.paste(party, FAMILY);
        const link = await it.create(party, 'Anna');
        const train = answersTo(party.questions, 'By train');
        const before = await expected.person(party, 'Anna');
        const { date_state = '' } = await app.statesOf(party.address);
        const seen = { people_state: before.state, date_state };
        const first = await it.respond(party, link, ['Anna'], { note: 'First', ...train });
        expect(first.status).toBe(303);
        return { party, link, train, first, seen, before };
      };

      test.each([
        ['nobody is ticked', [], {}, 'Tick at least one person'],
        ['the note is too long', ['Ben'], { note: 'x'.repeat(501) }, '500 characters at most'],
        ['a required answer is missing', ['Ben'], { answer: '' }, 'Answer this question']
      ] as const)(
        'shows the response, the input and its problem: %s',
        async (_, who, sent, text) => {
          const { party, link, train, first } = await open();
          const { answer: missing, ...fields } = { answer: undefined, ...sent };
          const answers = missing === '' ? {} : train;
          const late = await it.respond(
            party,
            link,
            [...who],
            { note: 'Second', ...answers, ...fields },
            { of: 'Anna' }
          );
          expect(late.status).toBe(409);
          const { body } = late.answer;
          const shown = visibleText(body);
          expect(shown).toContain(ANSWERED);
          expect(shown).toContain('First');
          expect(shown).toContain(text);
          const note = 'note' in sent ? sent.note : 'Second';
          expect(body).toContain(`>${note}</textarea>`);
          expect(body).toContain(`name="id" value="${first.id}"`);
          expect(await it.responses(party)).toMatchObject([{ id: first.id, note: 'First' }]);
        }
      );

      test('says also when the date and the names are others now', async () => {
        const MOVED = 'The date may have changed since';
        const ALTERED = 'The host has changed the names';
        const { party, link, train, seen, before } = await open();
        const send = async () => {
          const late = await it.respond(party, link, ['Ben'], { ...train, ...seen });
          expect(late.status).toBe(409);
          const text = visibleText(late.answer.body);
          expect(text).toContain(ANSWERED);
          return { text, body: late.answer.body };
        };
        const same = (await send()).text;
        expect([same.includes(MOVED), same.includes(ALTERED)]).toEqual([false, false]);

        await app.set(party, { startsAt: inDays(25), rescheduledAt: new Date() });
        const moved = (await send()).text;
        expect([moved.includes(MOVED), moved.includes(ALTERED)]).toEqual([true, false]);

        const add = { state: before.state, name_new: 'Otto', age_new: 'adult' };
        expect((await expected.edit(party, before.household.id, 'add', add)).status).toBe(303);
        const { text, body } = await send();
        expect([text.includes(MOVED), text.includes(ALTERED)]).toEqual([true, true]);
        // Only one of the explanations has the focus.
        expect(body.match(/autofocus/g)?.length ?? 0).toBeLessThanOrEqual(1);
        // The form is about what the page shows now, so sending it again counts.
        const [id = '', state = ''] = ['id', 'state'].map(
          (name) => new RegExp(`name="${name}" value="([^"]*)"`).exec(body)?.[1]
        );
        expect((await it.change(party, link, id, ['Ben'], { ...train, state })).status).toBe(303);
      });
    });

    test('a form with a problem is still about the names that it has shown', async () => {
      const party = await expected.inviteWith(FAMILY);
      const link = await it.create(party, 'Anna');
      const before = await expected.person(party, 'Anna');
      const add = { state: before.state, name_new: 'Otto', age_new: 'adult' };
      expect((await expected.edit(party, before.household.id, 'add', add)).status).toBe(303);
      const wrong = await it.respond(
        party,
        link,
        [],
        { people_state: before.state },
        { of: 'Anna' }
      );
      expect(wrong.status).toBe(400);
      expect(wrong.answer.body).toContain(`name="people_state" value="${before.state}"`);
    });

    test('a visit gets the response only on the page that shows it', async () => {
      const party = await expected.inviteWith(FAMILY);
      const link = await it.create(party, 'Anna');
      await it.respond(party, link, ['Anna'], { note: 'First' });
      for (const path of ['', '/__data.json']) {
        expect((await it.open(link, path)).body).not.toContain('First');
      }
      expect((await it.open(link, '/reply')).body).toContain('First');
    });

    test('the same form twice stores it once, and keeps its link', async () => {
      const party = await expected.inviteWith(FAMILY);
      const link = await it.create(party, 'Anna');
      const token = newToken();
      const answers = await Promise.all([
        ...[it.respond(party, link, ['Ben'], {}, { token })],
        ...[it.respond(party, link, ['Ben'], {}, { token })]
      ]);
      for (const { answer } of answers) {
        expect(answer.status).toBe(303);
        expect(answer.headers.location).toBe(`${party.address}/reply`);
      }
      expect(await it.responses(party)).toHaveLength(1);
      const own = await app.get(`${party.address}/reply`, `response_token=${token}`);
      expect(own.status).toBe(200);
    });

    test('a second person changes it, and the link of the first one stays valid', async () => {
      const party = await expected.inviteWith(FAMILY);
      const [one, two] = [await it.create(party, 'Anna'), await it.create(party, 'Anna')];
      const first = await it.respond(party, one, ['Anna'], { note: 'First' });
      const seen = (await it.open(two, '/reply')).body;
      const state = /name="state" value="([^"]*)"/.exec(seen)?.[1] ?? '';
      expect(
        (await it.change(party, two, first.id, ['Ben', 'Nele'], { state, note: 'Second' })).status
      ).toBe(303);
      expect(await it.namesIn(first.id)).toBe('Ben Nele');
      const own = await app.get(`${party.address}/reply`, first.cookie);
      expect(own.status).toBe(200);
      expect(own.body).toContain('Second');
      // The first person had the page open all the time.
      const late = await it.change(party, one, first.id, ['Anna'], { state, note: 'Third' });
      expect(late.status).toBe(409);
      expect(visibleText(late.body)).toContain('The response has changed in the meantime');
      expect(await it.namesIn(first.id)).toBe('Ben Nele');
      const asFirst = await app.change(first, { state, name: 'Anna', note: 'Third' });
      expect(asFirst.status).toBe(409);
      expect((await app.read(first))?.note).toBe('Second');
    });

    test('deleted by somebody, the household is open again and can respond anew', async () => {
      const party = await expected.inviteWith(FAMILY);
      const [one, two] = [await it.create(party, 'Anna'), await it.create(party, 'Anna')];
      const first = await it.respond(party, one, ['Anna']);
      const deleted = await it.withdraw(party, two, first.id);
      expect([deleted.status, deleted.headers.location]).toEqual([
        ...[303, `${party.address}/personal/reply/deleted`]
      ]);
      expect((await it.open(two, '/reply/deleted')).status).toBe(200);
      expect((await app.get(`${party.address}/reply`, first.cookie)).status).toBe(404);
      expect((await app.get(`/r/${first.token}`)).status).toBe(404);
      const missing = await app.get(`${party.address}/host/missing`, party.cookie);
      expect(visibleText(missing.body)).toContain('Open (1)');
      // A second form for the deletion does no harm, also once there is another response.
      expect((await it.withdraw(party, one, first.id)).status).toBe(303);
      const again = await it.respond(party, two, ['Ben']);
      expect(again.status).toBe(303);
      expect((await it.withdraw(party, one, first.id)).status).toBe(404);
      expect(await app.read(again)).toBeDefined();
      // The page that said so leads to what there is now.
      const late = await it.open(two, '/reply/deleted');
      expect([late.status, late.headers.location]).toEqual([303, `${party.address}/personal`]);
    });

    test('a form for the deletion says so only when its response is gone', async () => {
      const party = await expected.inviteWith(`${FAMILY}\nZoe`);
      const link = await it.create(party, 'Anna');
      const first = await it.respond(party, link, ['Anna'], { note: 'First' });
      // The same device has opened the link of another household since.
      const zoe = await it.create(party, 'Zoe');
      expect((await it.withdraw(party, zoe, first.id)).status).toBe(404);
      // The same household has a new link, which no longer leads to this response.
      await it.revoke(party, 'Anna');
      const next = await it.create(party, 'Anna');
      expect((await it.withdraw(party, next, first.id)).status).toBe(404);
      expect((await app.read(first))?.note).toBe('First');
      // Whoever has the link of the response can still delete it. After that, it is true for all.
      const own = { id: first.id };
      expect(await statusOf(app.post(`${party.address}/reply/delete`, own, first.cookie))).toBe(
        303
      );
      for (const other of [zoe, next]) {
        expect((await it.withdraw(party, other, first.id)).status).toBe(303);
      }
    });

    test('its name is the first adult who comes, and nobody else when all decline', async () => {
      const party = await expected.inviteWith('Nele (child) + Anna + Ben');
      const link = await it.create(party, 'Anna');
      const first = await it.respond(party, link, ['Nele', 'Ben']);
      expect(await it.namesIn(first.id)).toBe('Ben Nele');
      await it.change(party, link, first.id, ['Nele']);
      expect(await it.namesIn(first.id)).toBe('Nele');
      await it.change(party, link, first.id, ['Ben'], { status: 'no' });
      expect(await it.namesIn(first.id)).toBe('Nele');
      // Another name on the list changes no response that is stored already.
      const { household } = await expected.person(party, 'Nele');
      const people = household.people.map((who) => ({
        ...who,
        name: who.name === 'Nele' ? 'Nelly' : who.name
      }));
      const fields = { ...expected.peopleFields(people), state: '' };
      const { state } = expected.peopleFields(household.people);
      const renamed = await expected.edit(party, household.id, 'people', {
        ...{ ...fields, state: state ?? '' }
      });
      expect(renamed.status).toBe(303);
      expect(await it.namesIn(first.id)).toBe('Nele');
    });

    test('a form with other names than the list has now stores nothing and shows them', async () => {
      const party = await expected.inviteWith(FAMILY);
      const link = await it.create(party, 'Anna');
      const before = await expected.person(party, 'Anna');
      const add = { state: before.state, name_new: 'Otto', age_new: 'adult' };
      expect((await expected.edit(party, before.household.id, 'add', add)).status).toBe(303);
      const sent = await it.respond(party, link, ['Ben'], { people_state: before.state });
      expect(sent.status).toBe(409);
      expect(visibleText(sent.answer.body)).toContain('The host has changed the names');
      expect(sent.answer.body).toMatch(/value="[\w-]+" type="checkbox"|type="checkbox"/);
      expect(visibleText(sent.answer.body)).toContain('Otto');
      expect(await it.responses(party)).toEqual([]);
    });
  });

  describe('how many people can come', () => {
    test('three people of a household, although nobody may bring anybody', async () => {
      const party = await expected.inviteWith(`${FAMILY}\nZoe`, { maxCompanions: 0 });
      const link = await it.create(party, 'Anna');
      expect(visibleText((await it.open(link)).body)).not.toContain('for you alone');
      const foreign = (await expected.person(party, 'Zoe')).id;
      // A fourth one: as a companion, somebody of another household, or nobody at all.
      const all = ['Anna', 'Ben', 'Nele'];
      const extra = await it.respond(party, link, all, { companion_adults: '1' });
      expect(extra.status).toBe(400);
      expect(visibleText(extra.answer.body)).toContain('Tick 3 people at most.');
      expect((await it.respond(party, link, [...all, foreign])).status).toBe(404);
      expect((await it.respond(party, link, [...all, newToken()])).status).toBe(404);
      expect(await it.responses(party)).toEqual([]);

      const sent = await it.respond(party, link, all);
      expect(sent.status).toBe(303);
      expect(await it.namesIn(sent.id)).toBe('Anna Ben Nele');

      // The same over the link of the response, as long as it came over the personal one.
      const change = (fields: Record<string, string>) =>
        statusOf(app.change(sent, { name: 'Anna', ...fields }));
      expect(await change({ companion_adults: '1', companion_children: '2' })).toBe(400);
      expect(await change({ companion_adults: '1' })).toBe(303);
      expect(await change({ companion_adults: '1', companion_children: '1' })).toBe(303);
      await it.revoke(party, 'Anna');
      // Whoever is in the response stays, and nobody else comes along after that.
      expect(await change({ companion_adults: '1', companion_children: '1' })).toBe(303);
      expect(await change({ companion_adults: '1' })).toBe(303);
      expect(await change({ companion_adults: '1', companion_children: '1' })).toBe(400);
    });

    test('a single person brings as many as the host allows', async () => {
      const party = await expected.inviteWith('Zoe', { maxCompanions: 1 });
      const link = await it.create(party, 'Zoe');
      const own = (await it.open(link)).body;
      expect(own).not.toContain('name="person"');
      expect(own).not.toContain('name="name"');
      expect(visibleText(own)).toContain('Response for Zoe');
      expect(
        (await it.respond(party, link, [], { companion_adults: '2' }, { of: 'Zoe' })).status
      ).toBe(400);
      const fields = { companion_adults: '1', name: 'Eve' };
      const sent = await it.respond(party, link, [], fields, { of: 'Zoe' });
      expect(sent.status).toBe(303);
      expect(await it.responses(party)).toMatchObject([{ name: 'Zoe', companions: 1 }]);
      await app.set(party, { maxCompanions: 0 });
      const alone = await expected.inviteWith('Yan', { maxCompanions: 0 });
      const text = visibleText((await it.open(await it.create(alone, 'Yan'))).body);
      expect(text).toContain('The invitation is for you alone.');
    });

    test('nobody ticked is no response, unless the household declines', async () => {
      const party = await expected.inviteWith(FAMILY);
      const link = await it.create(party, 'Anna');
      const sent = await it.respond(party, link, [], {}, { of: 'Anna' });
      expect(sent.status).toBe(400);
      expect(visibleText(sent.answer.body)).toContain('Tick at least one person.');
      const no = await it.respond(party, link, [], { status: 'no' }, { of: 'Anna' });
      expect(no.status).toBe(303);
      expect(await it.responses(party)).toMatchObject([{ name: 'Anna', status: 'no' }]);
    });
  });

  describe('links of one household', () => {
    test('the eleventh one ends the first one, and the others stay valid', async () => {
      const party = await expected.inviteWith(`${FAMILY}\nZoe`);
      const other = await it.create(party, 'Zoe');
      const links: Link[] = [];
      for (let n = 0; n < 10; n++) links.push(await it.create(party, 'Anna'));
      const valid = () => Promise.all([...links, other].map(it.isValid));
      expect(await valid()).toEqual(Array.from({ length: 11 }, () => true));
      const id = await it.idOf(party, 'Anna');
      const page = await app.get(`${it.base(party)}/household?id=${id}`, party.cookie);
      expect(visibleText(page.body)).toContain('10 links are valid already. With the next one');
      links.push(await it.create(party, 'Anna'));
      expect(await valid()).toEqual([false, ...Array.from({ length: 11 }, () => true)]);
    });

    test('the same form twice creates one link, and shows it both times', async () => {
      const party = await expected.inviteWith(FAMILY);
      const token = newToken();
      const answers = await Promise.all([1, 2].map(() => it.send(party, 'Anna', { token })));
      for (const { status, body, headers } of answers) {
        expect(status).toBe(200);
        expect(headers['cache-control']).toContain('no-store');
        expect(body.includes(`/p/${token}`)).toBe(true);
      }
      expect(await it.validLinks(party)).toBe(1);
      // The page itself never shows it again.
      const id = await it.idOf(party, 'Anna');
      const page = await app.get(`${it.base(party)}/household?id=${id}`, party.cookie);
      expect(page.body.includes(token)).toBe(false);
      await it.revoke(party, 'Anna');
      expect((await it.send(party, 'Anna', { token })).status).toBe(409);
      expect(await it.validLinks(party)).toBe(0);
    });

    test('names that have changed since are shown to the host first', async () => {
      const party = await expected.inviteWith(FAMILY);
      const answer = await it.send(party, 'Anna', { state: 'x' });
      expect(answer.status).toBe(409);
      expect(visibleText(answer.body)).toContain('The names have changed in the meantime.');
      expect(await it.validLinks(party)).toBe(0);
    });

    test('revoked, they end at once, and nothing that is sent after that is stored', async () => {
      for (const revoke of [
        (party: Party) => it.revoke(party, 'Anna'),
        (party: Party) => it.revokeAll(party)
      ]) {
        const party = await expected.inviteWith(FAMILY);
        const link = await it.create(party, 'Anna');
        const first = await it.respond(party, link, ['Anna'], { note: 'First' });
        expect((await revoke(party)).status).toBe(303);
        expect(await it.isValid(link)).toBe(false);
        const answers = [
          await it.change(party, link, first.id, ['Ben'], { note: 'Late' }),
          await it.confirm(party, link, first.id),
          await it.withdraw(party, link, first.id),
          (await it.respond(party, link, ['Ben'])).answer
        ];
        for (const { status, body } of answers) {
          expect(status).toBe(403);
          expect(visibleText(body)).toContain(ENDED);
          expect(body).not.toContain('Party');
        }
        expect(await it.responses(party)).toMatchObject([
          { id: first.id, name: 'Anna', note: 'First', viaHouseholdId: null }
        ]);
        // It still belongs to its household, and whoever has responded keeps the own link.
        expect(await assignments.nameOf(party, first)).toBe('Anna + Ben + Nele');
        expect((await app.get(`${party.address}/reply`, first.cookie)).status).toBe(200);
        expect(await statusOf(app.change(first, { name: 'Anna', note: 'My own note' }))).toBe(303);
        expect((await app.read(first))?.note).toBe('My own note');

        // A new link begins another response, and neither of both shows the other one.
        const next = await it.create(party, 'Anna');
        const page = (await it.open(next)).body;
        expect(visibleText(page)).toContain('The host already has a response for you.');
        expect(page).not.toContain('My own note');
        const second = await it.respond(party, next, ['Ben'], { note: 'Second' });
        expect(second.status).toBe(303);
        expect((await app.get(`${party.address}/reply`, first.cookie)).body).not.toContain(
          'Second'
        );
        expect((await it.open(next, '/reply')).body).not.toContain('My own note');
      }
    });

    test.each(['respond', 'change', 'confirm', 'delete'] as const)(
      'a form that waits for the revocation stores nothing: %s',
      async (action) => {
        const party = await expected.inviteWith(FAMILY);
        const link = await it.create(party, 'Anna');
        const first =
          action === 'respond' ? undefined : await it.respond(party, link, ['Anna', 'Ben']);
        const id = first?.id ?? '';
        const read = () =>
          app.query(
            `select response.*, (select count(*)::int from companion where response_id = response.id)
             from response where event_id = $1`,
            [party.id]
          );
        const before = await read();
        expect(before).toHaveLength(first ? 1 : 0);
        const host = await app.connect();
        try {
          await host.query('begin');
          await host.query('select 1 from event where id = $1 for update', [party.id]);
          const sent = {
            respond: async () => (await it.respond(party, link, ['Anna'])).answer,
            change: () => it.change(party, link, id, ['Ben'], { note: 'Late' }),
            confirm: () => it.confirm(party, link, id),
            delete: () => it.withdraw(party, link, id)
          }[action]();
          await expect
            .poll(async () => (await app.query('select 1 from pg_locks where not granted')).length)
            .toBeGreaterThan(0);
          await host.query('update guest_link set revoked_at = now() where event_id = $1', [
            party.id
          ]);
          await host.query('commit');
          const { status, body } = await sent;
          expect(status).toBe(403);
          expect(visibleText(body)).toContain(ENDED);
        } finally {
          host.release();
        }
        expect(await read()).toEqual(before);
      }
    );
  });

  describe('links for all households', () => {
    const open = async (party: Party) => {
      const { body } = await app.get(it.base(party), party.cookie);
      const field = (name: string) =>
        new RegExp(`name="${name}" value="([^"]*)"`).exec(body)?.[1] ?? '';
      return { text: visibleText(body), key: field('key'), state: field('state') };
    };
    const download = (party: Party, fields: Record<string, string>) =>
      app.post(`${it.base(party)}/export`, fields, party.cookie);

    test('the same form gives the same file, and creates the links once', async () => {
      const party = await expected.inviteWith(`${FAMILY}\n=SUM(A1)\nZoe`);
      const { key, state } = await open(party);
      const files = await Promise.all([1, 2].map(() => download(party, { key, state })));
      files.push(await download(party, { key, state }));
      for (const { status, headers, body } of files) {
        expect(status).toBe(200);
        expect(headers['content-type']).toBe('text/csv; charset=utf-8');
        expect(headers['content-disposition']).toBe('attachment; filename="personal-links.csv"');
        expect(headers['cache-control']).toBe('no-store');
        expect(headers['x-content-type-options']).toBe('nosniff');
        expect(body === files[0]?.body).toBe(true);
      }
      expect(await it.validLinks(party)).toBe(3);
      const rows = (files[0]?.body ?? '').trim().split(/\r\n/);
      expect(rows).toHaveLength(4);
      expect(rows[1]).toMatch(/^"?Anna, Ben and Nele"?,/);
      // A name that looks like a formula is only a text.
      expect(rows[2]).toMatch(/^"?'=SUM\(A1\)/);
      const tokens = rows.slice(1).map((row) => /\/p\/([\w-]{43})"?$/.exec(row)?.[1] ?? '');
      expect(new Set(tokens).size).toBe(3);
      for (const [index, token] of tokens.entries()) {
        const { body } = await it.open(it.linkOf(party, token));
        expect(visibleText(body)).toContain(
          `Hello ${['Anna, Ben and Nele', '=SUM(A1)', 'Zoe'][index]}`
        );
      }
      // Once something has changed, this form creates nothing any more.
      await it.revoke(party, 'Zoe');
      const late = await download(party, { key, state });
      expect([late.status, late.headers.location]).toEqual([303, it.base(party)]);
      expect(await it.validLinks(party)).toBe(2);
    });

    test('a form from before a revocation creates nothing', async () => {
      const party = await expected.inviteWith('Anna\nBen');
      const link = await it.create(party, 'Anna');
      for (const revoke of [() => it.revoke(party, 'Anna'), () => it.revokeAll(party)]) {
        await it.create(party, 'Ben');
        const form = await open(party);
        await revoke();
        const before = await it.validLinks(party);
        const answer = await app.post(`${it.base(party)}/export`, form, party.cookie);
        expect([answer.status, answer.headers.location]).toEqual([303, it.base(party)]);
        expect(await it.validLinks(party)).toBe(before);
      }
      expect(await it.isValid(link)).toBe(false);
      const again = await app.post(`${it.base(party)}/export`, await open(party), party.cookie);
      expect(again.status).toBe(200);
      expect(await it.validLinks(party)).toBe(2);
    });

    test('a form from before two households were merged and split creates nothing', async () => {
      const party = await expected.inviteWith('Anna\nBen');
      await it.create(party, 'Anna');
      await it.create(party, 'Ben');
      await it.revoke(party, 'Ben');
      const form = await open(party);
      const before = await expected.list(party);
      const [anna, ben] = [
        await expected.person(party, 'Anna'),
        await expected.person(party, 'Ben')
      ];
      const merge = { state: anna.state, other: `${ben.household.id}.${ben.state}` };
      await expected.edit(party, anna.household.id, 'merge', merge);
      const { id, state } = await expected.person(party, 'Ben');
      await expected.edit(party, anna.household.id, 'split', { state, person: id });
      // The same names, and as many revoked links as before.
      expect(await expected.list(party)).toEqual(before);
      expect((await download(party, form)).status).toBe(303);
      expect(await it.validLinks(party)).toBe(0);
    });

    test('the page says how many households lose their oldest link', async () => {
      const party = await expected.inviteWith('Anna\nBen\nZoe');
      expect((await open(party)).text).not.toContain('The oldest one stops working');
      const first = [await it.create(party, 'Anna'), await it.create(party, 'Ben')];
      for (let n = 0; n < 9; n++) for (const name of ['Anna', 'Ben']) await it.create(party, name);
      const { text, key, state } = await open(party);
      expect(text).toContain('2 households already have 10 valid links.');
      expect((await download(party, { key, state })).status).toBe(200);
      for (const link of first) expect(await it.isValid(link)).toBe(false);
      expect(await it.validLinks(party)).toBe(21);
    });

    test('a list that has changed since creates nothing, and neither does an empty one', async () => {
      const party = await expected.inviteWith('Anna');
      const { key, state } = await open(party);
      await expected.paste(party, 'Ben');
      expect((await download(party, { key, state })).status).toBe(303);
      const empty = await app.invite();
      expect((await open(empty)).text).toContain('Your guest list is empty.');
      expect((await download(empty, { key: newToken(), state: '' })).status).toBe(303);
      for (const { id } of [party, empty]) expect(await it.validLinks({ id })).toBe(0);
      expect((await download(party, { state })).status).toBe(400);
      const visit = await app.get(`${it.base(party)}/export`, party.cookie);
      expect(visit.status).toBe(405);
    });
  });

  describe('changes of the list', () => {
    const respondBoth = async () => {
      const party = await expected.inviteWith('Anna + Ben\nZoe');
      const [anna, zoe] = [await it.create(party, 'Anna'), await it.create(party, 'Zoe')];
      const first = await it.respond(party, anna, ['Anna', 'Ben']);
      const second = await it.respond(party, zoe, [], {}, { of: 'Zoe' });
      expect([first.status, second.status]).toEqual([303, 303]);
      return { party, anna, zoe, first, second };
    };
    const split = async (party: Party, name: string, fields: Record<string, string> = {}) => {
      const { id, state, household } = await expected.person(party, name);
      const sent = { state, person: id, ...fields };
      return statusOf(expected.edit(party, household.id, 'split', sent));
    };

    test('a response over a personal link stays with its household', async () => {
      const { party, first } = await respondBoth();
      for (const send of [
        () => assignments.assign(party, first, 'Zoe'),
        () => assignments.nobody(party, first),
        () => assignments.undo(party, first)
      ]) {
        const answer = await send();
        expect(answer.status).toBe(409);
        expect(visibleText(answer.body)).toContain('came over the personal link of the household');
      }
      const zoe = await assignments.valueFor(party, 'Zoe');
      await assignments.confirm(party, `${first.id}.${zoe}`);
      expect(await assignments.nameOf(party, first)).toBe('Anna + Ben');
      await it.revoke(party, 'Anna');
      expect((await assignments.assign(party, first, 'Zoe')).status).toBe(303);
      expect(await assignments.nameOf(party, first)).toBe('Zoe');
    });

    test('two households with such responses become one, whose new links show neither', async () => {
      const { party, anna, zoe, first, second } = await respondBoth();
      const [one, two] = [
        await expected.person(party, 'Anna'),
        await expected.person(party, 'Zoe')
      ];
      const page = `${expected.base(party)}/household?id=${one.household.id}`;
      expect(visibleText((await app.get(page, party.cookie)).body)).toContain(
        'The personal links of both households are revoked.'
      );
      const fields = { state: one.state, other: `${two.household.id}.${two.state}` };
      expect(await statusOf(expected.edit(party, one.household.id, 'merge', fields))).toBe(303);
      expect(await it.isValid(anna)).toBe(false);
      expect(await it.isValid(zoe)).toBe(false);
      for (const guest of [first, second]) {
        expect(await assignments.nameOf(party, guest)).toBe('Anna + Ben + Zoe');
        expect((await app.get(`${party.address}/reply`, guest.cookie)).status).toBe(200);
      }
      const rows = await it.responses(party);
      expect(rows.map(({ viaHouseholdId }) => viaHouseholdId)).toEqual([null, null]);
      const next = await it.create(party, 'Anna');
      expect((await it.open(next, '/reply')).status).toBe(303);
      expect((await it.respond(party, next, ['Zoe'])).status).toBe(303);
      expect(await it.responses(party)).toHaveLength(3);
    });

    test('somebody who leaves ends no link, unless the host wants it', async () => {
      const { party, anna, first } = await respondBoth();
      expect(await split(party, 'Ben')).toBe(303);
      expect(await it.isValid(anna)).toBe(true);
      expect(await assignments.nameOf(party, first)).toBe('Anna');
      // The response still says what the household has sent, and the household can correct it.
      expect(await it.namesIn(first.id)).toBe('Anna Ben');
      const page = visibleText((await it.open(anna, '/reply')).body);
      expect(page).toContain('Ben');
      expect((await it.change(party, anna, first.id, ['Anna'])).status).toBe(303);
      expect(await it.namesIn(first.id)).toBe('Anna');

      const other = await respondBoth();
      expect(await split(other.party, 'Ben', { revoke: 'yes' })).toBe(303);
      expect(await it.isValid(other.anna)).toBe(false);
      expect(await it.isValid(other.zoe)).toBe(true);
      expect((await app.get(`${other.party.address}/reply`, other.first.cookie)).status).toBe(200);
    });

    test.each([
      ['no', true],
      ['yes', false]
    ])('removing one person, and revoking the links: %s', async (revoke, isValid) => {
      const { party, anna, first } = await respondBoth();
      const { id, state, household } = await expected.person(party, 'Ben');
      const page = await app.get(`${expected.base(party)}/remove?person=${id}`, party.cookie);
      expect(visibleText(page.body)).toContain('could still see and change the response');
      expect(page.body).not.toMatch(/type="checkbox"[^>]* checked/);
      const fields = { state, revoke, household: household.id };
      const path = `${expected.base(party)}/remove?person=${id}`;
      expect((await app.post(path, fields, party.cookie)).status).toBe(303);
      expect(await it.isValid(anna)).toBe(isValid);
      expect(await assignments.nameOf(party, first)).toBe('Anna');
      expect((await app.get(`${party.address}/reply`, first.cookie)).status).toBe(200);
    });

    describe('the links of a household that somebody has left already', () => {
      const ENDED_NOTE = 'The personal links of this household are revoked.';
      const ELSEWHERE_NOTE =
        'The personal links of the previous household are revoked. This person is in another household now, and nobody was removed.';
      const CANCELLED_NOTE =
        'The event is cancelled, so nobody was moved out. The personal links of this household are revoked.';
      /** Both forms, as they were opened while Ben still belonged to the household. */
      const open = async () => {
        const all = await respondBoth();
        const { party } = all;
        const { id, state, household } = await expected.person(party, 'Ben');
        const send = {
          split: (fields: Record<string, string>) =>
            expected.edit(party, household.id, 'split', { state, person: id, ...fields }),
          remove: (fields: Record<string, string>) =>
            app.post(
              `${expected.base(party)}/remove?person=${id}`,
              { state, household: household.id, ...fields },
              party.cookie
            )
        };
        return { ...all, household, send };
      };
      /** What the host reads on the list after a form. */
      const readAfter = async (party: Party, answer: Awaited<ReturnType<typeof app.post>>) => {
        expect(answer.status).toBe(303);
        const done = (answer.headers['set-cookie'] ?? [])
          .map((line) => line.split(';')[0])
          .join('; ');
        const list = await app.get(expected.base(party), `${party.cookie}; ${done}`);
        return visibleText(list.body);
      };

      test.each(['split', 'remove'] as const)('end when the form asks for it: %s', async (way) => {
        const { party, anna, zoe, first, send } = await open();
        await readAfter(party, await send[way]({ revoke: 'no' }));
        expect(await it.isValid(anna)).toBe(true);
        const note = way === 'split' ? ELSEWHERE_NOTE : ENDED_NOTE;
        expect(await readAfter(party, await send[way]({ revoke: 'yes' }))).toContain(note);
        expect(await it.isValid(anna)).toBe(false);
        expect(await it.isValid(zoe)).toBe(true);
        expect((await app.get(`${party.address}/reply`, first.cookie)).status).toBe(200);
        // Once more does no harm.
        expect(await readAfter(party, await send[way]({ revoke: 'yes' }))).toContain(note);
      });

      test.each(['split', 'remove'] as const)(
        'end also when both forms arrive at the same moment: %s',
        async (way) => {
          for (let round = 0; round < 3; round++) {
            const { anna, send } = await open();
            const answers = await Promise.all([
              ...[send[way]({ revoke: 'no' }), send[way]({ revoke: 'yes' })]
            ]);
            expect(answers.map(({ status }) => status)).toEqual([303, 303]);
            expect(await it.isValid(anna)).toBe(false);
          }
        }
      );

      test.each([
        ['split', 'remove', ELSEWHERE_NOTE, ['Anna', 'Ben', 'Zoe']],
        ['remove', 'split', ENDED_NOTE, ['Anna', 'Zoe']]
      ] as const)(
        'end also when it was the other form: %s, then %s',
        async (first, late, note, list) => {
          const { party, anna, zoe, send } = await open();
          await readAfter(party, await send[first]({ revoke: 'no' }));
          const ben = first === 'split' ? await it.create(party, 'Ben') : undefined;
          expect(await readAfter(party, await send[late]({ revoke: 'yes' }))).toContain(note);
          expect(await it.isValid(anna)).toBe(false);
          expect(await it.isValid(zoe)).toBe(true);
          if (ben) expect(await it.isValid(ben)).toBe(true);
          expect(await expected.list(party)).toEqual(list);
        }
      );

      test.each(['split', 'remove'] as const)(
        'end also when the person has moved on to a third household: %s',
        async (way) => {
          const { party, anna, send } = await open();
          await readAfter(party, await send.split({ revoke: 'no' }));
          const [ben, other] = [
            await expected.person(party, 'Ben'),
            await expected.person(party, 'Zoe')
          ];
          const fields = { state: ben.state, other: `${other.household.id}.${other.state}` };
          expect(await statusOf(expected.edit(party, ben.household.id, 'merge', fields))).toBe(303);
          const both = await it.create(party, 'Zoe');
          const list = await expected.list(party);
          expect(list).toHaveLength(2);
          expect(await it.isValid(anna)).toBe(true);
          const text = await readAfter(party, await send[way]({ revoke: 'yes' }));
          expect(text).toContain(ELSEWHERE_NOTE);
          expect([await it.isValid(anna), await it.isValid(both)]).toEqual([false, true]);
          expect(await expected.list(party)).toEqual(list);
        }
      );

      test.each([
        ['split', 'remove'],
        ['remove', 'split']
      ] as const)(
        'end also when two different forms arrive at the same moment: %s, and %s with the choice',
        async (plain, ending) => {
          for (let round = 0; round < 3; round++) {
            const { anna, zoe, send } = await open();
            const [, answer] = await Promise.all([
              ...([send[plain]({ revoke: 'no' }), send[ending]({ revoke: 'yes' })] as const)
            ]);
            expect(answer?.status).toBe(303);
            expect([await it.isValid(anna), await it.isValid(zoe)]).toEqual([false, true]);
          }
        }
      );

      test.each(['split', 'remove'] as const)(
        'are still chosen when the page has to ask again: %s',
        async (way) => {
          const { party, anna, household, send } = await open();
          const names = expected.peopleFields(household.people);
          const [own] = household.people;
          await expected.edit(party, household.id, 'people', {
            ...{ ...names, [`name_${own?.id}`]: 'Anna Muster' }
          });
          const plain = await send[way]({ revoke: 'no' });
          expect(plain.status).toBe(409);
          const box = (body: string) => /<input[^>]*type="checkbox"[^>]*>/.exec(body)?.[0] ?? '';
          expect(box(plain.body)).toContain('name="revoke"');
          expect(box(plain.body)).not.toMatch(/ checked/);
          const asked = await send[way]({ revoke: 'yes' });
          expect(asked.status).toBe(409);
          expect(box(asked.body)).toMatch(/ checked/);
          expect(await it.isValid(anna)).toBe(true);
          const { state, id } = await expected.person(party, 'Ben');
          if (way === 'split') {
            const radio = new RegExp(`<input[^>]*value="${id}"[^>]*>`).exec(asked.body)?.[0];
            expect(radio).toMatch(/ checked/);
          }
          await readAfter(party, await send[way]({ revoke: 'yes', state }));
          expect(await it.isValid(anna)).toBe(false);
        }
      );

      describe.each(['split', 'remove'] as const)('with the choice, when refused: %s', (way) => {
        const NOT_YET = 'The personal links of this household are not revoked yet.';
        const isChosen = (body: string) =>
          / checked/.test(/<input[^>]*type="checkbox"[^>]*>/.exec(body)?.[0] ?? '');

        test('a page that asks again says that the links are not revoked yet', async () => {
          const { party, anna, household, send } = await open();
          const names = expected.peopleFields(household.people);
          const [own] = household.people;
          await expected.edit(party, household.id, 'people', {
            ...{ ...names, [`name_${own?.id}`]: 'Anna Muster' }
          });
          const plain = await send[way]({ revoke: 'no' });
          expect([plain.status, isChosen(plain.body)]).toEqual([409, false]);
          expect(visibleText(plain.body)).not.toContain(NOT_YET);
          const asked = await send[way]({ revoke: 'yes' });
          expect([asked.status, isChosen(asked.body)]).toEqual([409, true]);
          expect(visibleText(asked.body)).toContain(NOT_YET);
          expect(await it.isValid(anna)).toBe(true);
        });

        test('only the household that the form names loses its links', async () => {
          const party = await expected.inviteWith('Zoe\nAnna + Ben');
          const { id, state, household } = await expected.person(party, 'Ben');
          const zoe = await expected.person(party, 'Zoe');
          const merge = { state, other: `${zoe.household.id}.${zoe.state}` };
          expect(await statusOf(expected.edit(party, household.id, 'merge', merge))).toBe(303);
          expect(await split(party, 'Zoe')).toBe(303);
          // The same people with the same names, but another household.
          const now = await expected.person(party, 'Ben');
          expect(now.state).toBe(state);
          expect(now.household.id).not.toBe(household.id);
          const link = await it.create(party, 'Anna');
          const list = await expected.list(party);
          const fields = { state, revoke: 'yes', household: household.id };
          const answer =
            way === 'split'
              ? await expected.edit(party, household.id, 'split', { ...fields, person: id })
              : await app.post(`${expected.base(party)}/remove?person=${id}`, fields, party.cookie);
          expect(await it.isValid(link)).toBe(true);
          expect(await expected.list(party)).toEqual(list);
          if (way === 'split') {
            const text = await readAfter(party, answer);
            expect(text).toContain('This entry no longer exists.');
            expect(text).not.toContain('are revoked');
          } else {
            expect([answer.status, isChosen(answer.body)]).toEqual([409, false]);
            expect(visibleText(answer.body)).toContain('Nothing has been removed yet.');
            expect(visibleText(answer.body)).not.toContain('are revoked');
          }
        });

        test.each(['cancelled', 'after the start', 'closed'] as const)(
          'the links end also when the event is %s',
          async (state) => {
            for (const hasLeft of [false, true]) {
              const { party, anna, zoe, send } = await open();
              if (hasLeft) await readAfter(party, await send.split({ revoke: 'no' }));
              const list = await expected.list(party);
              await app.set(
                party,
                {
                  cancelled: { status: 'cancelled' as const },
                  'after the start': { startsAt: inDays(-HOUR) },
                  closed: { responsesClosedAt: inDays(-HOUR) }
                }[state]
              );
              const text = await readAfter(party, await send[way]({ revoke: 'yes' }));
              expect([await it.isValid(anna), await it.isValid(zoe)]).toEqual([false, true]);
              const isRefused = way === 'split' && state === 'cancelled';
              expect(text.includes(CANCELLED_NOTE)).toBe(isRefused);
              expect(text.includes(ELSEWHERE_NOTE)).toBe(hasLeft && !isRefused);
              if (isRefused || hasLeft) expect(await expected.list(party)).toEqual(list);
            }
          }
        );
      });

      test('end with a form that the cancellation has overtaken, and only with the choice', async () => {
        const { party, anna, household, send } = await open();
        await app.set(party, { status: 'cancelled' });
        const plain = await send.split({ revoke: 'no' });
        expect(plain.status).toBe(409);
        expect(await it.isValid(anna)).toBe(true);
        expect(await expected.list(party)).toEqual(['Anna + Ben', 'Zoe']);
        // The household is gone, so nothing says that its links ended just now.
        const { state } = await expected.person(party, 'Anna');
        await expected.remove(party, `id=${household.id}`, state);
        const late = await readAfter(party, await send.split({ revoke: 'yes' }));
        expect(late).toContain('This entry no longer exists.');
        expect(late).not.toContain('are revoked');
      });

      test('in a cancelled event, belong to it, or nothing says that they ended', async () => {
        const [{ party, anna, send }, other] = [await open(), await open()];
        await app.set(party, { status: 'cancelled' });
        const { id, state } = await expected.person(party, 'Ben');
        const fields = { state, person: id, revoke: 'yes' };
        const answer = await expected.edit(party, other.household.id, 'split', fields);
        expect(await readAfter(party, answer)).not.toContain('are revoked');
        expect([await it.isValid(anna), await it.isValid(other.anna)]).toEqual([true, true]);
        await readAfter(party, await send.remove({ revoke: 'yes' }));
        expect(await it.isValid(anna)).toBe(false);
        // Somebody who is not on the list any more.
        const next = await open();
        await readAfter(next.party, await next.send.remove({ revoke: 'no' }));
        await app.set(next.party, { status: 'cancelled' });
        const late = await readAfter(next.party, await next.send.split({ revoke: 'yes' }));
        expect(late).toContain(CANCELLED_NOTE);
        expect(await it.isValid(next.anna)).toBe(false);
      });

      test('stay when the list has no room for one more household, and the page says so', async () => {
        const others = Array.from({ length: 199 }, (_, index) => `Guest ${index}`).join('\n');
        const party = await expected.inviteWith(`Anna + Ben\n${others}`);
        const anna = await it.create(party, 'Anna');
        const { id, state, household } = await expected.person(party, 'Ben');
        const send = (revoke: string) =>
          expected.edit(party, household.id, 'split', { state, person: id, revoke });
        const note = 'The personal links of this household are not revoked yet.';
        const plain = await send('no');
        expect(plain.status).toBe(409);
        expect(visibleText(plain.body)).not.toContain(note);
        const answer = await send('yes');
        expect(answer.status).toBe(409);
        expect(visibleText(answer.body)).toContain('Your list already has 200 households.');
        expect(visibleText(answer.body)).toContain(note);
        expect(answer.body).toMatch(/<input[^>]*name="revoke"[^>]* checked/);
        expect(await it.isValid(anna)).toBe(true);
      });

      test.each([undefined, 'nobody'])('stay when the form names no person: %s', async (person) => {
        const { party, anna, household } = await open();
        const { state } = await expected.person(party, 'Ben');
        const fields = { state, revoke: 'yes', ...(person && { person }) };
        const answer = await expected.edit(party, household.id, 'split', fields);
        expect(answer.status).toBe(400);
        const text = visibleText(answer.body);
        expect(text).toContain('Choose a person.');
        expect(text).toContain('The personal links of this household are not revoked yet.');
        expect(answer.body).toMatch(/<input[^>]*name="revoke"[^>]* checked/);
        expect(await it.isValid(anna)).toBe(true);
      });

      test('end with a form that arrives once more, also those created since', async () => {
        for (const way of ['split', 'remove'] as const) {
          const { party, send } = await open();
          await readAfter(party, await send[way]({ revoke: 'yes' }));
          const next = await it.create(party, 'Anna');
          const note = way === 'split' ? ELSEWHERE_NOTE : ENDED_NOTE;
          expect(await readAfter(party, await send[way]({ revoke: 'yes' }))).toContain(note);
          expect(await it.isValid(next)).toBe(false);
        }
      });

      test('belong to this event, or nothing says that they ended', async () => {
        const { party, anna, send } = await open();
        const other = await open();
        const foreign = other.household.id;
        await readAfter(party, await send.remove({ revoke: 'no' }));
        const answer = await send.remove({ revoke: 'yes', household: foreign });
        expect(await readAfter(party, answer)).not.toContain(ENDED_NOTE);
        // A form that does not say which household it means.
        expect((await send.remove({ revoke: 'yes', household: '' })).status).toBe(400);
        expect(await it.isValid(anna)).toBe(true);
        expect(await it.isValid(other.anna)).toBe(true);
        // The household is gone with its links.
        const { household, state } = await expected.person(party, 'Anna');
        await expected.remove(party, `id=${household.id}`, state);
        const late = await readAfter(party, await send.remove({ revoke: 'yes' }));
        expect(late).toContain('This entry no longer exists.');
        expect(late).not.toContain(ENDED_NOTE);
      });
    });

    test('a household that is removed takes its links along, and its response stays', async () => {
      const { party, anna, zoe, first } = await respondBoth();
      const { household, state } = await expected.person(party, 'Anna');
      expect((await expected.remove(party, `id=${household.id}`, state)).status).toBe(303);
      expect(await it.isValid(anna)).toBe(false);
      expect(await it.isValid(zoe)).toBe(true);
      const links = 'select 1 from guest_link where household_id = $1';
      expect(await app.query(links, [household.id])).toEqual([]);
      expect(await it.responses(party)).toMatchObject([
        { id: first.id, householdId: null, viaHouseholdId: null, inviteeId: null, companions: 1 },
        { name: 'Zoe' }
      ]);
      expect((await app.get(`${party.address}/reply`, first.cookie)).status).toBe(200);
    });
  });

  describe('an open invitation that people can only view', () => {
    test('takes no new response, also from a form that was open before', async () => {
      const party = await expected.inviteWith(`${FAMILY}\nZoe`);
      const link = await it.create(party, 'Anna');
      const own = await app.respond(party.address, { name: 'Carla' });
      expect((await it.restrict(party)).status).toBe(303);
      const late = await app.respond(party.address, { name: 'Mallory' });
      expect(late.status).toBe(409);
      const ask = 'Please respond with your personal link.';
      expect(visibleText(late.answer.body)).toContain(ask);
      const page = await app.get(party.address);
      expect(visibleText(page.body)).toContain(ask);
      expect(page.body).not.toContain('name="status"');
      // Everything else stays possible.
      expect(await statusOf(app.change(own, { name: 'Carla', note: 'Cake' }))).toBe(303);
      expect((await app.enter(party)).status).toBe(303);
      expect((await it.respond(party, link, ['Anna'])).status).toBe(303);
      expect((await it.responses(party)).map(({ name }) => name)).toEqual([
        ...['Carla', 'Rosa', 'Anna']
      ]);
      expect((await it.reopen(party)).status).toBe(303);
      expect((await app.respond(party.address, { name: 'Dora' })).status).toBe(303);
    });

    test('a form that waits while the host decides it stores nothing', async () => {
      const party = await app.invite();
      const host = await app.connect();
      try {
        await host.query('begin');
        await host.query('update event set open_replies = false where id = $1', [party.id]);
        const sent = app.respond(party.address, { name: 'Mallory' });
        await expect
          .poll(async () => (await app.query('select 1 from pg_locks where not granted')).length)
          .toBeGreaterThan(0);
        await host.query('commit');
        expect((await sent).status).toBe(409);
      } finally {
        host.release();
      }
      expect(await it.responses(party)).toEqual([]);
    });

    test('tells the host how many households cannot respond', async () => {
      const party = await expected.inviteWith('Anna\nBen\nZoe');
      const count = async (page = '/host') =>
        /(\d+) households? ha(?:s|ve) no valid|All households|nobody can respond/.exec(
          visibleText((await app.get(party.address + page, party.cookie)).body)
        )?.[0];
      await it.create(party, 'Anna');
      const before = visibleText((await app.get(it.base(party), party.cookie)).body);
      expect(before).toContain('2 households have no valid personal link');
      expect(await count()).toBeUndefined();
      await it.restrict(party);
      for (const page of ['/host', '/host/personal']) {
        expect(await count(page)).toBe('2 households have no valid');
      }
      await it.create(party, 'Ben');
      await it.create(party, 'Zoe');
      expect(await count()).toBe('All households');
      await it.revoke(party, 'Zoe');
      expect(await count()).toBe('1 household has no valid');
      await it.revokeAll(party);
      expect(await count()).toBe('3 households have no valid');
      const empty = await app.invite();
      await it.restrict(empty);
      const text = visibleText((await app.get(`${empty.address}/host`, empty.cookie)).body);
      expect(text).toContain('Your guest list is empty. With “view only”, nobody can respond.');
    });
  });

  describe('reminders', () => {
    const LIST = ['Open', 'Assigned', 'Maybe', 'Yes'].map((name) => `${name} Muster`).join('\n');
    const setUp = async () => {
      const party = await expected.inviteWith(LIST);
      const assigned = await app.respond(party.address, { name: 'Otto', status: 'maybe' });
      await assignments.assign(party, assigned, 'Assigned Muster');
      for (const [name, status] of [
        ['Maybe Muster', 'maybe'],
        ['Yes Muster', 'yes']
      ] as const) {
        const link = await it.create(party, name);
        expect((await it.respond(party, link, [], { status }, { of: name })).status).toBe(303);
      }
      return party;
    };
    const names = ['Open', 'Assigned', 'Maybe', 'Yes'].map((name) => `${name} Muster`);
    /** For whom the page offers a personal link, and for whom the form creates one. */
    const offers = async (party: Party) => {
      const { body } = await app.get(`${party.address}/host/missing`, party.cookie);
      const isOffered = [];
      const isCreated = [];
      for (const name of names) {
        isOffered.push(
          body.includes(`household?id=${await it.idOf(party, name)}&amp;for=reminder`)
        );
        const token = newToken();
        const answer = await it.send(party, name, { token, query: '&for=reminder' });
        isCreated.push(answer.status === 200);
        const text = visibleText(answer.body);
        expect(text.includes('A little reminder: Party')).toBe(answer.status === 200);
      }
      return { isOffered, isCreated };
    };

    test('with a personal link only where it leads to what is missing', async () => {
      const party = await setUp();
      const expected = [true, false, true, false];
      expect(await offers(party)).toEqual({ isOffered: expected, isCreated: expected });
      // With another date, everybody who has said yes has to confirm it.
      await app.query('update event set rescheduled_at = clock_timestamp() where id = $1', [
        party.id
      ]);
      const { body } = await app.get(`${party.address}/host/missing`, party.cookie);
      const isOffered = [];
      for (const name of names) {
        isOffered.push(
          body.includes(`household?id=${await it.idOf(party, name)}&amp;for=reminder`)
        );
      }
      expect(isOffered).toEqual([true, false, true, true]);
    });

    test('never contain a personal link in a text for the group, and respect the open one', async () => {
      const party = await setUp();
      const read = async () => (await app.get(`${party.address}/host/missing`, party.cookie)).body;
      expect(await read()).not.toMatch(/\/p\/[\w-]/);
      expect(visibleText(await read())).toContain('No reply yet?');
      await it.restrict(party);
      const body = await read();
      expect(body).not.toMatch(/\/p\/[\w-]/);
      // Somebody without a response cannot answer with the open link, so the text says with which.
      const text = visibleText(body);
      expect(text).toContain('Please respond with your personal link.');
      expect(text).toContain('Not sure yet?');
      // It names nobody, and is the same for everybody.
      const message = /<p[^>]*class="message[^>]*>([^<]*)</.exec(body)?.[1] ?? '';
      expect(message).toContain('No reply yet? It helps with the planning. Please respond with');
      for (const name of [...names, 'Muster', 'Otto', party.token]) {
        expect(message).not.toContain(name);
      }
      expect(visibleText(body)).toContain('So you remind people here with a personal link.');
      const id = await it.idOf(party, 'Open Muster');
      expect(body).toContain(`household?id=${id}&amp;for=reminder`);
      // The host can still note the reminder.
      expect(body).toContain(`name="household" type="checkbox" value="${id}"`);
    });
  });

  test('without a list, the text for the group asks nobody for a personal response', async () => {
    const party = await app.invite();
    const read = async () =>
      visibleText((await app.get(`${party.address}/host/missing`, party.cookie)).body);
    expect(await read()).toContain('No reply yet?');
    await it.restrict(party);
    expect(await read()).not.toMatch(/No reply yet\?|personal link\./);
  });

  test('a draft can be prepared for personal invitations only', async () => {
    const party = await app.invite({ status: 'draft' });
    const before = await app.readEvent(party);
    expect((await it.restrict(party)).status).toBe(303);
    const after = await app.readEvent(party);
    expect(after.openReplies).toBe(false);
    // Like every other change of a draft, this gives it more time.
    expect(after.deleteAfter.getTime()).toBeGreaterThan(before.deleteAfter.getTime());
    const page = await app.get(`${party.address}/host/preview`, party.cookie);
    expect(visibleText(page.body)).toContain('The open invitation is set to “view only”.');
  });
});
