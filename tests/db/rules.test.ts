import { randomUUID } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { deadlineOf } from '#lib/deadline.ts';
import { toInstant, toLocal } from '#lib/event-time.ts';
import type { event } from '#lib/server/db/schema.ts';
import { newToken } from '#lib/server/token.ts';
import { answersTo, DAY, inDays, useParty, type Party } from '../party.ts';
import { POSTGRES_VERSIONS } from './postgres.ts';

// Who may do what and when. Every form is sent without its page, as from one that was opened before
// the host has changed something.

const HOUR = 60 * 60 * 1000;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR);
const dayOf = (date: Date, zone = 'Europe/Zurich') => toLocal(date, zone).date;

type Changes = Partial<typeof event.$inferInsert>;
const PASSED: Changes = {
  ...{ rsvpDate: dayOf(inDays(-1)), rsvpDeadline: hoursAgo(1), silenceMeans: 'no' }
};
const CLOSED: Changes = { responsesClosedAt: hoursAgo(1) };

/** The answers of the server: stored, not possible, or no longer possible. */
const [OK, NO, OVER] = [303, 400, 409];

interface State {
  name: string;
  changes: Changes;
  /** New responses: yes, maybe, no, and yes with one companion. */
  fresh: [number, number, number, number];
  /** A guest who comes with two companions: same, maybe, no, with three, with one. */
  comes: [number, number, number, number, number];
  /** A guest who may come: same, yes, no. */
  may: [number, number, number];
  /** A guest who does not come: same, yes, maybe. */
  declined: [number, number, number];
}
const all = (status: number) => ({
  fresh: [status, status, status, status] as State['fresh'],
  comes: [status, status, status, status, status] as State['comes'],
  may: [status, status, status] as State['may'],
  declined: [status, status, status] as State['declined']
});
const STATES: State[] = [
  { name: 'open', changes: {}, ...all(OK) },
  { name: 'after the deadline', changes: PASSED, ...all(OK) },
  {
    name: 'closed',
    changes: CLOSED,
    fresh: [OVER, OVER, OVER, OVER],
    comes: [OK, NO, OK, NO, OK],
    may: [OK, NO, OK],
    declined: [OK, NO, NO]
  },
  {
    name: 'closed after the deadline, with everything switched off',
    changes: { ...PASSED, ...CLOSED, maxCompanions: 0, allowMaybe: false },
    fresh: [OVER, OVER, OVER, OVER],
    comes: [OK, NO, OK, NO, OK],
    may: [OK, NO, OK],
    declined: [OK, NO, NO]
  },
  {
    name: 'with a lower limit for companions',
    changes: { maxCompanions: 0 },
    fresh: [OK, OK, OK, NO],
    comes: [OK, OK, OK, NO, OK],
    may: [OK, OK, OK],
    declined: [OK, OK, OK]
  },
  {
    name: 'without maybe',
    changes: { allowMaybe: false },
    fresh: [OK, NO, OK, OK],
    comes: [OK, NO, OK, OK, OK],
    may: [OK, OK, OK],
    declined: [OK, OK, NO]
  },
  { name: 'after the start', changes: { startsAt: hoursAgo(1) }, ...all(OVER) },
  { name: 'cancelled', changes: { status: 'cancelled' }, ...all(OVER) },
  {
    name: 'closed and after the start',
    changes: { ...CLOSED, startsAt: hoursAgo(1) },
    ...all(OVER)
  }
];

describe.each(POSTGRES_VERSIONS)('the rules for responses on Postgres %i', (version) => {
  const app = useParty(version);
  const count = async (table: string, { id }: { id: string }) =>
    (
      await app.query<{ rows: number }>(
        `select count(*)::int as rows from ${table} where event_id = $1`,
        [id]
      )
    )[0]?.rows;

  describe.each(STATES)('$name', ({ changes, fresh, comes, may, declined }) => {
    test('new responses', async () => {
      const party = await app.invite();
      await app.set(party, changes);
      const forms: Record<string, string>[] = [
        { status: 'yes' },
        { status: 'maybe' },
        { status: 'no' },
        { status: 'yes', companion_adults: '1' }
      ];
      const answers = [];
      for (const form of forms) answers.push((await app.respond(party.address, form)).status);
      expect(answers).toEqual(fresh);
      expect(await count('response', party)).toBe(fresh.filter((status) => status === OK).length);
    });

    test.each([
      [
        'who comes',
        { status: 'yes', companion_adults: '2' },
        [
          { status: 'yes', companion_adults: '2' },
          { status: 'maybe', companion_adults: '2' },
          { status: 'no' },
          { status: 'yes', companion_adults: '2', companion_children: '1' },
          { status: 'yes', companion_children: '1' }
        ],
        comes
      ],
      [
        'who may come',
        { status: 'maybe' },
        [{ status: 'maybe' }, { status: 'yes' }, { status: 'no' }],
        may
      ],
      [
        'who has declined',
        { status: 'no' },
        [{ status: 'no' }, { status: 'yes' }, { status: 'maybe' }],
        declined
      ]
    ])('changes by a guest %s', async (_, first, forms, expected) => {
      const answers = [];
      for (const form of forms) {
        const party = await app.invite();
        const guest = await app.respond(party.address, first);
        expect(guest.status).toBe(OK);
        const before = await app.read(guest);
        await app.set(party, changes);
        const sent = { ...(form as Record<string, string>), note: 'New note' };
        const { status } = await app.change(guest, sent);
        answers.push(status);
        const after = await app.read(guest);
        if (status === OK) expect(after).toMatchObject({ status: form.status, note: 'New note' });
        else expect(after).toEqual(before);
      }
      expect(answers).toEqual(expected);
    });
  });

  test('a guest page explains a choice that is no longer possible, and keeps the rest', async () => {
    const party = await app.invite();
    const guest = await app.respond(party.address);
    await app.set(party, { allowMaybe: false });
    for (const answer of [
      await app.change(guest, { status: 'maybe', note: 'Kept note' }),
      (await app.respond(party.address, { status: 'maybe', note: 'Kept note' })).answer
    ]) {
      expect(answer.status).toBe(400);
      expect(answer.body).toContain('This answer is no longer possible');
      expect(answer.body).toContain('Kept note');
      expect(answer.body).not.toContain('value="maybe"');
    }
  });

  test('an answer is late when its status has changed after the deadline of today', async () => {
    const party = await app.invite({ rsvpDate: dayOf(inDays(5)) });
    const guest = await app.respond(party.address);
    const isLate = async () => {
      const page = await app.get(`${party.address}/host/guests`, party.cookie);
      expect(page.status).toBe(200);
      return page.body.includes('(after the deadline)');
    };
    expect(await isLate()).toBe(false);
    // The deadline has passed since the guest has responded. Another note is no other answer.
    await app.query("update response set guest_status_at = now() - interval '2 hours'");
    await app.set(party, { rsvpDeadline: hoursAgo(1) });
    expect(await isLate()).toBe(false);
    const early = (await app.read(guest))?.guestStatusAt;
    expect((await app.change(guest, { note: 'x', companion_adults: '1' })).status).toBe(303);
    expect((await app.read(guest))?.guestStatusAt).toEqual(early);
    expect(await isLate()).toBe(false);
    expect((await app.change(guest, { status: 'maybe' })).status).toBe(303);
    expect(await isLate()).toBe(true);
    // Nobody is late for a deadline that has moved, or that is gone.
    await app.set(party, { rsvpDeadline: inDays(1) });
    expect(await isLate()).toBe(false);
    await app.set(party, { rsvpDeadline: null, rsvpDate: null });
    expect(await isLate()).toBe(false);
    // The deadline itself is already late, one moment before is not.
    await app.query('update response set guest_status_at = $1', [inDays(1)]);
    await app.set(party, { rsvpDeadline: null });
    await app.query('update event set rsvp_deadline = guest_status_at from response');
    expect(await isLate()).toBe(true);
    await app.query("update event set rsvp_deadline = rsvp_deadline + interval '1 microsecond'");
    expect(await isLate()).toBe(false);
  });

  describe('closing responses', () => {
    const press = (party: Party, action: string, cookie = party.cookie) =>
      app.post(`${party.address}/host?/${action}`, {}, cookie);

    test('stops new ones until the host opens them again', async () => {
      const party = await app.invite();
      expect((await press(party, 'close')).status).toBe(303);
      const { responsesClosedAt } = await app.readEvent(party);
      expect(responsesClosedAt).not.toBeNull();
      // Twice changes nothing.
      expect((await press(party, 'close')).status).toBe(303);
      expect((await app.readEvent(party)).responsesClosedAt).toEqual(responsesClosedAt);
      const refused = await app.respond(party.address);
      expect(refused.status).toBe(409);
      expect(refused.answer.body).toContain('not taking new responses at the moment');
      expect(refused.answer.headers['set-cookie']).toBeUndefined();

      for (let times = 0; times < 2; times++) {
        expect((await press(party, 'reopen')).status).toBe(303);
        expect((await app.readEvent(party)).responsesClosedAt).toBeNull();
      }
      expect((await app.respond(party.address)).status).toBe(303);
    });

    test('is only possible for a published event, until it starts', async () => {
      const party = await app.invite();
      for (const changes of [
        { startsAt: hoursAgo(1) },
        { startsAt: inDays(1), status: 'cancelled' }
      ] as const) {
        await app.set(party, changes);
        for (const action of ['close', 'reopen']) {
          const { status, body } = await press(party, action);
          expect(status).toBe(409);
          expect(body).toContain('Responses are no longer possible');
        }
      }
      expect((await app.readEvent(party)).responsesClosedAt).toBeNull();
      const draft = await app.invite({ status: 'draft' });
      await press(draft, 'close');
      expect((await app.readEvent(draft)).responsesClosedAt).toBeNull();
    });

    test('at the same moment as responses lets none in afterwards', async () => {
      const party = await app.invite();
      // On a busy computer, somebody may wait too long for the others. That answer is an error, and
      // the log names this reason. Every other error counts.
      const waitedTooLong = () => app.output().split('code 55P03').length - 1;
      const before = waitedTooLong();
      const answers = await Promise.all([
        press(party, 'close'),
        ...Array.from({ length: 12 }, () => app.respond(party.address))
      ]);
      const refused = answers.filter(({ status }) => status === 503).length;
      await expect.poll(() => waitedTooLong() - before).toBe(refused);
      const [closed, ...guests] = answers;
      if (closed?.status === 503) expect((await press(party, 'close')).status).toBe(303);
      else expect(closed?.status).toBe(303);
      const stored = guests.filter(({ status }) => status === 303);
      for (const { status } of guests) expect([303, 409, 503]).toContain(status);
      expect(await count('response', party)).toBe(stored.length);
      expect((await app.respond(party.address)).status).toBe(409);
    });
  });

  describe('questions', () => {
    const TRAIN = { label: 'How do you travel?' };
    const FOOD = { label: 'Cake?', type: 'choice' as const, options: ['Cake', 'Salad'] };

    test('are answered by guests who come, and by nobody else', async () => {
      const party = await app.invite({}, [
        { ...TRAIN, required: true },
        { ...FOOD, required: true },
        { label: 'Early?', type: 'yes_no', required: true },
        { label: 'Diet', type: 'diet' }
      ]);
      const [train, food, early, diet] = party.questions.map(({ id }) => id);
      const answers = answersTo(party.questions, 'By train', 'Salad', 'no', 'Nuts');
      const yes = await app.respond(party.address, { ...answers, companion_adults: '1' });
      expect(yes.status).toBe(303);
      const stored = {
        ...{ [String(train)]: 'By train', [String(food)]: 'Salad' },
        ...{ [String(early)]: 'no', [String(diet)]: 'Nuts' }
      };
      expect((await app.read(yes))?.answers).toEqual(stored);

      const missing = await app.respond(party.address, { note: 'Kept note' });
      expect(missing.status).toBe(400);
      expect(missing.answer.body.split('Answer this question').length - 1).toBe(3);
      expect(missing.answer.body).toContain('Kept note');
      for (const status of ['maybe', 'no']) {
        expect((await app.respond(party.address, { status })).status).toBe(303);
      }

      // Everything that belongs to «yes» goes with it.
      const names = { companion_adults: '1', adult_names: 'Bob', ...answers };
      expect((await app.change(yes, { status: 'no', note: 'Sorry', ...names })).status).toBe(303);
      expect(await app.read(yes)).toMatchObject({
        ...{ status: 'no', note: 'Sorry', companionAdults: 0, adultNames: [], answers: {} }
      });
      expect(await count('answer', party)).toBe(0);
    });

    test('that come or go after the form was opened', async () => {
      const party = await app.invite({}, [TRAIN, FOOD]);
      const [, food] = party.questions;
      const answers = answersTo(party.questions, 'By train', 'Cake');
      await app.query('delete from question where id = $1', [party.questions[0]?.id]);
      // An answer to a question that is gone is no problem.
      const guest = await app.respond(party.address, answers);
      expect(guest.status).toBe(303);
      expect((await app.read(guest))?.answers).toEqual({ [food?.id ?? '']: 'Cake' });

      const [added] = await app.query<{ id: string }>(
        `insert into question (event_id, label, type, required, position)
         values ($1, 'New question', 'text', true, 3) returning id`,
        [party.id]
      );
      const sent = { ...answers, note: 'Kept note', companion_adults: '1' };
      for (const answer of [
        await app.change(guest, sent),
        (await app.respond(party.address, sent)).answer
      ]) {
        expect(answer.status).toBe(400);
        expect(answer.body).toContain('Answer this question');
        expect(answer.body).toContain('Kept note');
      }
      // Until then, everything stays as it was.
      expect((await app.read(guest))?.answers).toEqual({ [food?.id ?? '']: 'Cake' });
      const complete = { ...sent, [`question_${added?.id}`]: 'Now answered' };
      expect((await app.change(guest, complete)).status).toBe(303);
    });

    const save = (party: Party, fields: Record<string, string> = {}, id: string = randomUUID()) =>
      app.post(
        `${party.address}/host/questions?/save`,
        { id, type: 'text', label: 'How?', options: '', required: 'no', ...fields },
        party.cookie
      );
    const labels = async (party: Party) => (await app.questionsOf(party)).map((it) => it.label);

    test('can all be changed until somebody responds, then only added, moved and deleted', async () => {
      const party = await app.invite({}, [TRAIN, FOOD]);
      const [train, food] = party.questions;
      const edit = (label: string) => save(party, { label, replaces: train?.id ?? '' });
      expect((await edit('By bus?')).status).toBe(303);
      expect(await labels(party)).toEqual(['By bus?', 'Cake?']);
      const [bus] = await app.questionsOf(party);
      // Another text is another question, so no answer from an older form belongs to it.
      expect(bus?.id === train?.id).toBe(false);

      const guest = await app.respond(party.address, { [`question_${bus?.id}`]: 'Yes' });
      expect(guest.status).toBe(303);
      const refused = await save(party, { label: 'By plane?', replaces: bus?.id ?? '' });
      expect(refused.status).toBe(409);
      expect(refused.body).toContain('Somebody has responded in the meantime');
      expect(refused.body).toContain('value="By plane?"');
      expect(await labels(party)).toEqual(['By bus?', 'Cake?']);

      expect((await save(party, { label: 'New?', required: 'yes' })).status).toBe(303);
      const move = (id = '', place = '1') =>
        app.post(`${party.address}/host/questions?/move`, { id, place }, party.cookie);
      // Twice moves it once.
      for (let times = 0; times < 2; times++) {
        expect((await move(food?.id)).status).toBe(303);
        expect(await labels(party)).toEqual(['Cake?', 'By bus?', 'New?']);
      }
      expect((await move(food?.id, '99')).status).toBe(303);
      expect(await labels(party)).toEqual(['By bus?', 'New?', 'Cake?']);
      expect((await app.read(guest))?.answers).toEqual({ [bus?.id ?? '']: 'Yes' });

      const remove = (id = '', fields: Record<string, string> = {}) =>
        app.post(`${party.address}/host/questions/delete?id=${id}`, fields, party.cookie);
      // The host has not read yet that there is an answer.
      const warning = await remove(bus?.id);
      expect(warning.status).toBe(409);
      expect(warning.body).toContain('1 answer to this question is deleted, too');
      expect(await count('answer', party)).toBe(1);
      for (let times = 0; times < 2; times++) {
        expect((await remove(bus?.id, { warned: 'yes' })).status).toBe(303);
        expect(await labels(party)).toEqual(['New?', 'Cake?']);
      }
      expect(await count('answer', party)).toBe(0);
      expect(await app.read(guest)).toMatchObject({ status: 'yes', answers: {} });
      // Without an answer, there is nothing to warn about.
      expect((await remove(food?.id)).status).toBe(303);
      expect(await labels(party)).toEqual(['New?']);
    });

    test('stay as they are once the event has started or is cancelled', async () => {
      const party = await app.invite({}, [TRAIN, FOOD]);
      const [train] = party.questions;
      for (const changes of [
        { startsAt: hoursAgo(1) },
        { startsAt: inDays(1), status: 'cancelled' }
      ] as const) {
        await app.set(party, changes);
        for (const answer of [
          await save(party),
          await save(party, { replaces: train?.id ?? '' }),
          await app.post(
            `${party.address}/host/questions?/move`,
            { id: train?.id ?? '', place: '2' },
            party.cookie
          )
        ]) {
          expect(answer.status).toBe(409);
          expect(answer.body).toContain('can no longer be changed');
        }
        const remove = `${party.address}/host/questions/delete?id=${train?.id}`;
        expect((await app.post(remove, { warned: 'yes' }, party.cookie)).status).toBe(303);
      }
      expect(await app.questionsOf(party)).toEqual(party.questions);
    });

    test('are five at most, also when several forms arrive at once', async () => {
      const party = await app.invite({}, [TRAIN, FOOD]);
      const answers = await Promise.all(
        Array.from({ length: 6 }, (_, index) => save(party, { label: `New ${index}` }))
      );
      expect(answers.map(({ status }) => status).sort()).toEqual([303, 303, 303, 409, 409, 409]);
      expect(await app.questionsOf(party)).toHaveLength(5);
      expect((await save(party)).body).toContain('More than five questions are not possible');
    });

    test('a form that is sent several times adds one', async () => {
      const party = await app.invite();
      const id = randomUUID();
      const answers = await Promise.all(Array.from({ length: 5 }, () => save(party, {}, id)));
      expect(answers.map(({ status }) => status)).toEqual(Array(5).fill(303));
      // After going back, the same form changes what it has added.
      for (const label of ['Other', 'Other', 'Third', 'How?']) {
        expect((await save(party, { label }, id)).status).toBe(303);
        expect(await labels(party)).toEqual([label]);
      }
      expect((await save(party, { label: 'How?', required: 'yes' }, id)).status).toBe(303);
      expect(await app.questionsOf(party)).toMatchObject([{ label: 'How?', required: true }]);
    });

    test('the prepared question exists once', async () => {
      const party = await app.invite();
      const statuses = await Promise.all([1, 2, 3].map(() => save(party, { type: 'diet' })));
      expect(statuses.map(({ status }) => status).sort()).toEqual([303, 400, 400]);
      expect(await app.questionsOf(party)).toHaveLength(1);
    });

    test('no answer ever belongs to a text that its guest has not read', async () => {
      const outcomes = new Set<string>();
      for (let round = 0; round < 12; round++) {
        const party = await app.invite({}, [{ ...FOOD, required: true }]);
        const [food] = party.questions;
        const fields = {
          ...{ type: 'choice', label: 'Cake?', options: 'Salad\nCake\nSoup', required: 'yes' }
        };
        const respond = () => app.respond(party.address, answersTo(party.questions, 'Cake'));
        const edit = () => save(party, { ...fields, replaces: food?.id ?? '' });
        const [guest, edited] =
          round % 2 === 0
            ? await Promise.all([respond(), edit()])
            : await Promise.all([edit(), respond()]).then(([a, b]) => [b, a] as const);
        // One of both comes first, and the other one hears about it.
        outcomes.add(`${guest.status} ${edited.status}`);
        const [after] = await app.questionsOf(party);
        expect(after?.id === food?.id).toBe(guest.status === 303);
        expect(await count('answer', party)).toBe(guest.status === 303 ? 1 : 0);
      }
      for (const outcome of outcomes) expect(['303 409', '400 303']).toContain(outcome);
    });

    test('a host who waits for the first response hears about it', async () => {
      const party = await app.invite({}, [FOOD]);
      const client = await app.connect();
      try {
        // Holds the event, so that both wait in a known order.
        await client.query('begin');
        await client.query('select 1 from event where id = $1 for update', [party.id]);
        const waiting = async (number: number) => {
          await expect
            .poll(async () => {
              const [row] = await app.query<{ count: number }>(
                "select count(*)::int as count from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()"
              );
              return row?.count;
            })
            .toBe(number);
        };
        const guest = app.respond(party.address, answersTo(party.questions, 'Cake'));
        await waiting(1);
        const edited = save(party, { label: 'Other', replaces: party.questions[0]?.id ?? '' });
        await waiting(2);
        await client.query('commit');
        expect([(await guest).status, (await edited).status]).toEqual([303, 409]);
        expect(await labels(party)).toEqual(['Cake?']);
      } finally {
        client.release(true);
      }
    });

    test('deleting one while guests answer it leaves no error behind', async () => {
      const party = await app.invite({}, [TRAIN]);
      const remove = `${party.address}/host/questions/delete?id=${party.questions[0]?.id}`;
      const [deleted, ...guests] = await Promise.all([
        app.post(remove, { warned: 'yes' }, party.cookie),
        ...Array.from({ length: 8 }, () =>
          app.respond(party.address, answersTo(party.questions, 'By train'))
        )
      ]);
      expect([deleted, ...guests].map(({ status }) => status)).toEqual(Array(9).fill(303));
      expect(await count('answer', party)).toBe(0);
      expect(await count('response', party)).toBe(8);
    });

    test('a change gives a draft more time, and announces nothing new for a published event', async () => {
      const act = async (party: Party) => {
        const [first, second] = party.questions;
        const steps = [
          () => save(party),
          () => save(party, { label: 'Other', replaces: first?.id ?? '' }),
          () =>
            app.post(
              `${party.address}/host/questions?/move`,
              { id: second?.id ?? '', place: '1' },
              party.cookie
            ),
          () =>
            app.post(
              `${party.address}/host/questions/delete?id=${second?.id}`,
              { warned: 'yes' },
              party.cookie
            )
        ];
        const dates = [];
        for (const step of steps) {
          const soon = inDays(2);
          await app.set(party, { deleteAfter: soon });
          expect((await step()).status).toBe(303);
          dates.push(((await app.readEvent(party)).deleteAfter.getTime() - Date.now()) / DAY);
        }
        return dates;
      };
      for (const days of await act(await app.invite({ status: 'draft' }, [TRAIN, FOOD]))) {
        expect(days).toBeCloseTo(14, 1);
      }
      for (const days of await act(await app.invite({}, [TRAIN, FOOD]))) {
        expect(days).toBeCloseTo(2, 1);
      }
    });
  });

  describe('the deadline', () => {
    const edit = async (party: Party, fields: Record<string, string>) =>
      app.post(
        `${party.address}/host/edit`,
        {
          ...{ of: 'published', title: 'Party', host_name: 'Kim', locale: 'en-GB' },
          ...(await app.statesOf(party.address)),
          ...{ max_companions: '3', time_zone: 'Europe/Zurich', ...fields }
        },
        party.cookie
      );
    /** The next year with these days in the future, at most two years ahead. */
    const year = new Date(Date.now() + 366 * DAY).getUTCFullYear();

    test.each([
      // The clocks change in the night after this day, or during it.
      ['Europe/Zurich', `${year}-03-31`, '18:00'],
      ['America/St_Johns', `${year}-06-12`, '00:00'],
      ['Pacific/Kiritimati', `${year}-06-12`, '00:00'],
      ['Pacific/Pago_Pago', `${year}-06-12`, '23:59'],
      ['Africa/Cairo', `${year}-06-12`, '00:00']
    ])('in %s follows its day with every form', async (zone, start_date, start_time) => {
      const party = await app.invite();
      const startsAt = toInstant(start_date, start_time, zone);
      if (!(startsAt instanceof Date)) throw new Error('This time does not exist');
      const start = { start_date, start_time, time_zone: zone };
      const before = new Date(Date.parse(`${start_date}T00:00:00Z`) - 3 * DAY)
        .toISOString()
        .slice(0, 10);
      for (const rsvp_date of [before, start_date]) {
        expect((await edit(party, { ...start, rsvp_date, silence_means: 'no' })).status).toBe(303);
        const stored = await app.readEvent(party);
        expect(stored).toMatchObject({ rsvpDate: rsvp_date, silenceMeans: 'no' });
        expect(stored.rsvpDeadline).toEqual(deadlineOf(rsvp_date, startsAt, zone));
        // On the day of the event, the start is the end.
        if (rsvp_date === start_date) expect(stored.rsvpDeadline).toEqual(startsAt);
      }
      const day = new Date(Date.parse(`${start_date}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
      const late = await edit(party, { ...start, rsvp_date: day });
      expect(late.status).toBe(400);
      expect(late.body).toContain('cannot be after the day of the start');
    });

    test('keeps its day in another time zone, and gets a new moment', async () => {
      const party = await app.invite();
      const day = `${year}-06-12`;
      for (const start_time of ['00:00', '18:00']) {
        const start = { start_date: day, start_time };
        for (const rsvp_date of [`${year}-06-05`, `${year}-06-11`, day]) {
          const moments = new Set<number>();
          const first = await edit(party, { ...start, rsvp_date, silence_means: 'no' });
          expect(first.status).toBe(303);
          for (const zone of [
            ...['Europe/Zurich', 'Pacific/Kiritimati', 'America/St_Johns', 'Asia/Kolkata']
          ]) {
            // Also with a form that does not know the deadline.
            expect((await edit(party, { ...start, time_zone: zone })).status).toBe(303);
            const { rsvpDate, rsvpDeadline, silenceMeans } = await app.readEvent(party);
            expect({ rsvpDate, silenceMeans }).toEqual({ rsvpDate: rsvp_date, silenceMeans: 'no' });
            const next = new Date(Date.parse(`${rsvp_date}T00:00:00Z`) + DAY);
            const end =
              rsvp_date === day
                ? toInstant(day, start_time, zone)
                : toInstant(next.toISOString().slice(0, 10), '00:00', zone);
            expect(rsvpDeadline).toEqual(end);
            moments.add(rsvpDeadline?.getTime() ?? 0);
          }
          expect(moments.size).toBe(4);
        }
      }
    });

    test('never lies after a start that has moved without it', async () => {
      const party = await app.invite();
      const start = { start_date: `${year}-06-12`, start_time: '18:00' };
      const rsvp_date = `${year}-06-10`;
      expect((await edit(party, { ...start, rsvp_date, silence_means: 'no' })).status).toBe(303);
      const earlier = { start_date: `${year}-06-08`, start_time: '18:00' };
      expect((await edit(party, earlier)).status).toBe(303);
      const stored = await app.readEvent(party);
      expect(stored.rsvpDate).toBe(earlier.start_date);
      expect(stored.rsvpDeadline).toEqual(stored.startsAt);
    });

    test('that has passed keeps nobody from changing the rest', async () => {
      const party = await app.invite();
      await app.set(party, PASSED);
      const start = { start_date: dayOf(inDays(20)), start_time: '18:00', silence_means: 'no' };
      const fields = { ...start, title: 'Other', rsvp_date: PASSED.rsvpDate ?? '' };
      expect((await edit(party, fields)).status).toBe(303);
      expect(await app.readEvent(party)).toMatchObject({
        ...{ title: 'Other', rsvpDate: PASSED.rsvpDate, silenceMeans: 'no' }
      });
      // Another day has to be in the future.
      const other = await edit(party, { ...fields, rsvp_date: dayOf(inDays(-2)) });
      expect(other.status).toBe(400);
      expect(other.body).toContain('cannot be in the past');
    });

    test('a form without the new fields changes none of them, an empty one does', async () => {
      const party = await app.invite({
        ...{ allowMaybe: false, rsvpDate: dayOf(inDays(5)), silenceMeans: 'no' }
      });
      const settings = async () => {
        const { allowMaybe, rsvpDate, silenceMeans } = await app.readEvent(party);
        return { allowMaybe, rsvpDate, silenceMeans };
      };
      const before = await settings();
      const start = { start_date: dayOf(inDays(20)), start_time: '18:00' };
      expect((await edit(party, { ...start, title: 'Other' })).status).toBe(303);
      expect((await app.readEvent(party)).title).toBe('Other');
      expect(await settings()).toEqual(before);
      const alone = await edit(party, { ...start, rsvp_date: '', silence_means: 'no' });
      expect(alone.status).toBe(400);
      expect(await settings()).toEqual(before);
      const cleared = { rsvp_date: '', silence_means: 'open', allow_maybe: 'yes' };
      expect((await edit(party, { ...start, ...cleared })).status).toBe(303);
      expect(await settings()).toEqual({ allowMaybe: true, rsvpDate: null, silenceMeans: 'open' });
      expect((await app.readEvent(party)).rsvpDeadline).toBeNull();
      expect((await edit(party, { ...start, allow_maybe: 'no' })).status).toBe(303);
      expect((await settings()).allowMaybe).toBe(false);
    });
  });

  describe('a guest who deletes the own response', () => {
    const remove = (guest: { address: string; id: string; cookie: string }) =>
      app.post(`${guest.address}/reply/delete`, { id: guest.id }, guest.cookie);

    test.each([
      ['open', {}],
      ['closed', CLOSED],
      ['after the start', { startsAt: hoursAgo(1) }],
      ['cancelled', { status: 'cancelled' }]
    ] as [string, Changes][])('may do so when the event is %s', async (_, changes) => {
      const party = await app.invite({}, [TRAIN_QUESTION]);
      const fields = answersTo(party.questions, 'By train');
      const guest = await app.respond(party.address, { ...fields, companion_adults: '2' });
      const other = await app.respond(party.address, fields);
      await app.set(party, changes);
      const answer = await remove(guest);
      expect(answer.status).toBe(303);
      expect(answer.headers.location).toBe(`${party.address}/reply/deleted`);
      const [line = ''] = answer.headers['set-cookie'] ?? [];
      expect(line.startsWith('response_token=;')).toBe(true);
      expect(line.split('; ')).toEqual(
        expect.arrayContaining(['Max-Age=0', `Path=${party.address}`])
      );
      expect(await app.read(guest)).toBeUndefined();
      expect(await count('answer', party)).toBe(1);
      expect(
        await app.query('select 1 from companion where response_id = $1', [guest.id])
      ).toHaveLength(0);
      expect(await app.read(other)).toBeDefined();
      expect((await app.get(`/r/${guest.token}`)).status).toBe(404);
      expect((await app.get(`${party.address}/reply`, guest.cookie)).status).toBe(404);
      expect((await app.get(`${party.address}/reply/deleted`)).status).toBe(200);
    });

    test('reads that it is deleted only when it is', async () => {
      const party = await app.invite();
      const [one, two] = [await app.respond(party.address), await app.respond(party.address)];
      await remove(two);
      // The same device has opened the other response since, which somebody has deleted.
      const answer = await remove({ ...one, cookie: two.cookie });
      expect(answer.status).toBe(404);
      expect(await app.read(one)).toBeDefined();
      // The form that has deleted a response can arrive again.
      expect((await remove(two)).headers.location).toBe(`${party.address}/reply/deleted`);
      expect((await remove(one)).status).toBe(303);
      expect((await remove({ ...one, cookie: two.cookie })).status).toBe(303);
      // The page that said so leads to a response that the device has sent since.
      const page = `${party.address}/reply/deleted`;
      expect((await app.get(page, two.cookie)).status).toBe(200);
      const next = await app.respond(party.address);
      const late = await app.get(page, next.cookie);
      expect([late.status, late.headers.location]).toEqual([303, `${party.address}/reply`]);
    });

    test('needs an event that guests can open, at an address that can exist', async () => {
      for (const changes of [
        { status: 'draft' },
        { deleteAfter: hoursAgo(1) }
      ] satisfies Changes[]) {
        const party = await app.invite();
        const guest = await app.respond(party.address);
        await app.set(party, changes);
        expect((await remove(guest)).status).toBe(404);
        expect(await app.read(guest)).toBeDefined();
      }
      const party = await app.invite();
      const guest = await app.respond(party.address);
      const gone = { ...guest, cookie: `response_token=${newToken()}` };
      for (const id of ['a%20b', '%C3%A4', 'a.b', '%00', `${party.publicId}%0A`]) {
        for (const who of [guest, gone]) {
          const { status, headers } = await remove({ ...who, address: `/e/${id}` });
          expect(status).toBe(404);
          expect(headers['set-cookie']).toBeUndefined();
        }
      }
      expect(await app.read(guest)).toBeDefined();
    });

    test('several times at once deletes one, and says the same every time', async () => {
      const party = await app.invite();
      const guest = await app.respond(party.address);
      const answers = await Promise.all(Array.from({ length: 5 }, () => remove(guest)));
      expect(answers.map(({ status }) => status)).toEqual(Array(5).fill(303));
      expect((await remove(guest)).status).toBe(303);
      expect(await count('response', party)).toBe(0);
    });

    test('while another form changes it leaves nothing behind', async () => {
      const party = await app.invite({}, [TRAIN_QUESTION]);
      for (let round = 0; round < 8; round++) {
        const guest = await app.respond(party.address, answersTo(party.questions, 'By train'));
        const changes = answersTo(party.questions, 'By bus');
        const [changed, deleted] = await Promise.all([app.change(guest, changes), remove(guest)]);
        expect([303, 404]).toContain(changed.status);
        expect(deleted.status).toBe(303);
        expect(await app.read(guest)).toBeUndefined();
      }
      expect(await count('answer', party)).toBe(0);
    });
  });

  test('two forms that change the same response leave one of them, complete', async () => {
    const party = await app.invite({}, [TRAIN_QUESTION]);
    const guest = await app.respond(party.address, { companion_adults: '3' });
    const forms = ['A', 'B', 'C', 'D'].map((letter, index) => ({
      ...{ name: letter, companion_adults: String(index), ...answersTo(party.questions, letter) }
    }));
    const answers = await Promise.all(forms.map((form) => app.change(guest, form)));
    expect(answers.map(({ status }) => status)).toEqual(Array(4).fill(303));
    const stored = await app.read(guest);
    const letter = stored?.guestName ?? '';
    expect(stored).toMatchObject({
      companionAdults: ['A', 'B', 'C', 'D'].indexOf(letter),
      answers: { [party.questions[0]?.id ?? '']: letter }
    });
  });

  test('a form without a token of its own never changes another response', async () => {
    const party = await app.invite();
    const token = newToken();
    const first = await app.respond(party.address, {}, token);
    const second = await app.respond(party.address, { name: 'Other' }, token);
    expect([first.status, second.status]).toEqual([303, 409]);
    expect((await app.read(first))?.guestName).toBe('Mia');
  });
});

const TRAIN_QUESTION = { label: 'How do you travel?' };
