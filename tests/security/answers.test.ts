import { randomUUID } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { answerField, type Question } from '#lib/question.ts';
import { newToken } from '#lib/server/token.ts';
import { DUMP } from '../db/postgres.ts';
import { request } from '../http.ts';
import { answersTo, inDays, ORIGIN, useParty, type Party } from '../party.ts';

// Questions, answers and the rights of guests, for requests that no page of the app would send.

const app = useParty(19);

const QUESTIONS = [
  { label: 'How do you travel?' },
  { label: 'Cake?', type: 'choice' as const, options: ['Cake', 'Salad'] },
  { label: 'Early?', type: 'yes_no' as const },
  { label: 'Diet', type: 'diet' as const }
];
const TOO_MUCH = 'x'.repeat(20_000);
const SCRIPT = '"><script>alert(1)</script>';

const save = (party: Party, fields: Record<string, string> = {}, cookie = party.cookie) =>
  app.post(
    `${party.address}/host/questions?/save`,
    { id: randomUUID(), type: 'text', label: 'How?', options: '', required: 'no', ...fields },
    cookie
  );
const move = (party: Party, id: string, place: string, cookie = party.cookie) =>
  app.post(`${party.address}/host/questions?/move`, { id, place }, cookie);
const remove = (party: Party, id: string, cookie = party.cookie) =>
  app.post(`${party.address}/host/questions/delete?id=${id}`, { warned: 'yes' }, cookie);
const idOf = (questions: Question[], index: number) => questions[index]?.id ?? '';

describe('answers', () => {
  test('to a question of another event are rejected, with everything else', async () => {
    const [own, other] = [await app.invite({}, QUESTIONS), await app.invite({}, QUESTIONS)];
    const guest = await app.respond(own.address);
    const before = await app.read(guest);
    for (let index = 0; index < QUESTIONS.length; index++) {
      const foreign = { [answerField(idOf(other.questions, index))]: 'yes' };
      const added = await app.respond(own.address, { name: 'Foreign', ...foreign });
      expect({ index, status: added.status }).toEqual({ index, status: 404 });
      expect((await app.change(guest, { note: 'Foreign', ...foreign })).status).toBe(404);
    }
    expect(await app.read(guest)).toEqual(before);
    expect(await app.query("select 1 from response where guest_name = 'Foreign'")).toEqual([]);
    // The database itself refuses it, too.
    await expect(
      app.query(
        'insert into answer (event_id, response_id, question_id, value) values ($1, $2, $3, $4)',
        [...[own.id, guest.id, idOf(other.questions, 0), 'x']]
      )
    ).rejects.toMatchObject({ code: '23503' });
  });

  test('are only options of the question, in every type and status', async () => {
    const party = await app.invite({}, QUESTIONS);
    const guest = await app.respond(party.address);
    const wrong = [
      ...['Wine', 'cake', 'Cake\nSalad', '0', 'yes', TOO_MUCH, SCRIPT].map((value) => ({
        [answerField(idOf(party.questions, 1))]: value
      })),
      ...['Yes', 'true', '1', 'maybe', TOO_MUCH, SCRIPT].map((value) => ({
        [answerField(idOf(party.questions, 2))]: value
      })),
      ...[0, 3].map((index) => ({ [answerField(idOf(party.questions, index))]: TOO_MUCH }))
    ];
    for (const [index, fields] of wrong.entries()) {
      for (const status of ['yes', 'maybe']) {
        const added = await app.respond(party.address, { status, name: 'Wrong', ...fields });
        const changed = await app.change(guest, { status, ...fields });
        expect([index, added.status, changed.status]).toEqual([index, 400, 400]);
        for (const { body } of [added.answer, changed]) {
          expect(body).toContain('aria-invalid="true"');
          expect(body.includes('<script>alert')).toBe(false);
          expect(body.length).toBeLessThan(60_000);
        }
      }
    }
    expect((await app.read(guest))?.answers).toEqual({});
    expect(await app.query("select 1 from response where guest_name = 'Wrong'")).toEqual([]);
  });

  test('stay plain text on every page', async () => {
    const party = await app.invite({}, [
      { label: `Label ${SCRIPT}` },
      { label: 'Options', type: 'choice', options: [`Option ${SCRIPT}`, '{@html 1}'] }
    ]);
    const answers = answersTo(party.questions, `Answer ${SCRIPT}`, `Option ${SCRIPT}`);
    const guest = await app.respond(party.address, {
      ...{ ...answers, name: `Name ${SCRIPT}`, companion_adults: '1' },
      adult_names: `Companion ${SCRIPT}`
    });
    expect(guest.status).toBe(303);
    for (const [path, cookie] of [
      [party.address, ''],
      [`${party.address}/reply`, guest.cookie],
      [`${party.address}/reply/delete`, guest.cookie],
      [`${party.address}/host/guests`, party.cookie],
      [`${party.address}/host/guests/answers`, party.cookie],
      [`${party.address}/host/guests/answers?question=${idOf(party.questions, 0)}`, party.cookie],
      [`${party.address}/host/guests/change?id=${guest.id}`, party.cookie],
      [`${party.address}/host/guests/remove?id=${guest.id}`, party.cookie],
      [`${party.address}/host/questions`, party.cookie],
      [`${party.address}/host/questions/delete?id=${idOf(party.questions, 0)}`, party.cookie]
    ] as const) {
      const { status, body } = await app.get(path, cookie);
      expect({ path: path.slice(party.address.length), status }).toMatchObject({ status: 200 });
      expect(body.includes('&lt;script>alert(1)&lt;/script>')).toBe(true);
      expect(body.includes('<script>alert')).toBe(false);
    }
  });

  test('of a repeated field count once', async () => {
    const party = await app.invite({}, QUESTIONS);
    const token = newToken();
    const { date_state = '' } = await app.statesOf(party.address);
    const body = new URLSearchParams([
      ['date_state', date_state],
      ...[
        ['token', token],
        ['name', 'Mia'],
        ['name', 'Other'],
        ['status', 'yes']
      ],
      ...[
        ['status', 'no'],
        ['companion_adults', '1'],
        ['companion_adults', '9']
      ],
      ...['By train', 'By bus', TOO_MUCH].map((value) => [
        ...[answerField(idOf(party.questions, 0)), value]
      ])
    ]).toString();
    const answer = await request(app.port(), {
      ...{ method: 'POST', path: party.address, body },
      headers: {
        ...{ 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN },
        accept: 'text/html'
      }
    });
    expect(answer.status).toBe(303);
    const [stored] = await app.query('select id from response where event_id = $1', [party.id]);
    expect(await app.read(stored as { id: string })).toMatchObject({
      ...{ guestName: 'Mia', status: 'yes', companionAdults: 1 },
      answers: { [idOf(party.questions, 0)]: 'By train' }
    });
  });

  test('with unusual names are ignored', async () => {
    const party = await app.invite({}, QUESTIONS);
    const guest = await app.respond(party.address, {
      ...{ question_: 'x', question_1: 'x', question___proto__: 'x', question_constructor: 'x' },
      ...{ [answerField(randomUUID())]: 'x', [`question_${randomUUID()}' or 1=1`]: 'x' }
    });
    expect(guest.status).toBe(303);
    expect((await app.read(guest))?.answers).toEqual({});
  });

  test('and names of companions have limits, and belong to somebody', async () => {
    const party = await app.invite();
    const names = (fields: Record<string, string>) => app.respond(party.address, fields);
    const wrong: Record<string, string>[] = [
      { adult_names: 'Bob' },
      { companion_adults: '1', adult_names: 'Bob\nCem' },
      { companion_adults: '1', child_names: 'Bob' },
      { companion_children: '1', child_names: 'x'.repeat(81) },
      { companion_adults: '1', adult_names: TOO_MUCH }
    ];
    for (const fields of wrong) {
      const { status, answer } = await names(fields);
      expect(status).toBe(400);
      expect(answer.body.length).toBeLessThan(40_000);
    }
    expect((await names({ companion_adults: '3', adult_names: 'Bob' })).status).toBe(303);
  });
});

describe('the answers of a guest', () => {
  test('are only visible to this guest and the host', async () => {
    const party = await app.invite({}, QUESTIONS);
    const secret = {
      ...{ name: 'Hidden guest', note: 'Hidden note', companion_adults: '1' },
      ...{ adult_names: 'Hidden companion', ...answersTo(party.questions, 'Hidden answer') },
      [answerField(idOf(party.questions, 3))]: 'Hidden allergy'
    };
    const guest = await app.respond(party.address, secret);
    const other = await app.respond(party.address);
    const elsewhere = await app.invite();
    for (const cookie of ['', other.cookie, elsewhere.cookie]) {
      for (const page of [
        '',
        '/reply',
        '/reply/delete',
        '/reply/deleted',
        '/reply/confirm',
        '/host',
        '/host/guests',
        '/host/guests/answers',
        '/host/guests/export',
        `/host/guests/change?id=${guest.id}`,
        `/host/guests/remove?id=${guest.id}`,
        `/host/guests/confirm?id=${guest.id}`,
        `/host/guests/assign?id=${guest.id}`,
        '/host/guests/certain',
        '/host/cancel',
        '/host/print/card',
        '/host/questions'
      ]) {
        for (const data of ['', page === '' ? '/__data.json' : `/__data.json`]) {
          const { body } = await app.get(party.address + page + data, cookie);
          expect(body.includes('Hidden')).toBe(false);
        }
      }
    }
    for (const [page, cookie] of [
      ['/reply', guest.cookie],
      [`/host/guests/change?id=${guest.id}`, party.cookie],
      ['/host/guests/export', party.cookie]
    ] as const) {
      const { body } = await app.get(party.address + page, cookie);
      for (const text of ['guest', 'note', 'companion', 'answer', 'allergy']) {
        expect({ page, text, found: body.includes(`Hidden ${text}`) }).toMatchObject({
          found: true
        });
      }
    }
    expect(app.output()).not.toContain('Hidden');
  });

  test('are not changed or deleted with the link of another one', async () => {
    const [party, elsewhere] = [await app.invite({}, QUESTIONS), await app.invite()];
    const guest = await app.respond(party.address, answersTo(party.questions, 'By train'));
    const others = [
      await app.respond(party.address, { name: 'Other' }),
      await app.respond(elsewhere.address)
    ];
    const before = await app.read(guest);
    const cookies = [
      ...['', party.cookie, `response_token=${party.token}`, 'response_token=x'],
      ...others.map(({ cookie }) => cookie)
    ];
    for (const [index, cookie] of cookies.entries()) {
      const changed = await app.change({ ...guest, cookie }, { note: 'Foreign' });
      expect({ index, status: changed.status }).toEqual({ index, status: 404 });
      await app.post(`${guest.address}/reply/delete`, { id: guest.id }, cookie);
      expect(await app.read(guest)).toEqual(before);
    }
    // Neither with the right link and another ID, nor with the page of another event.
    for (const id of ['', 'x', others[0]?.id ?? '', randomUUID()]) {
      const answer = await app.post(`${guest.address}/reply/delete`, { id }, guest.cookie);
      expect(answer.status).toBe(404);
    }
    const wrongPlace = await app.post(
      `${elsewhere.address}/reply/delete`,
      { id: guest.id },
      guest.cookie
    );
    expect(wrongPlace.status).toBe(404);
    expect(await app.read(guest)).toEqual(before);
    for (const other of others) expect(await app.read(other)).toBeDefined();
  });

  test('are only deleted by a form of the app', async () => {
    const party = await app.invite();
    const guest = await app.respond(party.address);
    const path = `${party.address}/reply/delete`;
    for (const method of ['GET', 'HEAD', 'DELETE', 'PUT', 'PATCH']) {
      const headers = { cookie: guest.cookie, origin: ORIGIN };
      await request(app.port(), { method, path: `${path}?id=${guest.id}`, headers });
    }
    for (const origin of ['https://other.example', 'null']) {
      const answer = await app.post(path, { id: guest.id }, guest.cookie, origin);
      expect(answer.status).toBe(403);
    }
    expect(await app.read(guest)).toBeDefined();
    const asked = await app.get(path, guest.cookie);
    expect(asked.status).toBe(200);
    expect(asked.body).toContain('Delete your response?');
    expect(asked.body).toContain('Mia');
  });

  test('are gone from every table once they are deleted', async () => {
    const party = await app.invite({}, QUESTIONS);
    const guest = await app.respond(party.address, {
      ...{ name: 'Vanishing guest', note: 'Vanishing note', companion_adults: '1' },
      ...{ adult_names: 'Vanishing companion' },
      ...answersTo(party.questions, 'Vanishing answer', 'Cake', 'yes', 'Vanishing allergy')
    });
    const dump = async () =>
      (await app.query<{ content: string }>(DUMP)).map(({ content }) => content).join('\n');
    expect((await dump()).split('Vanishing').length - 1).toBe(5);
    const answer = await app.post(`${party.address}/reply/delete`, { id: guest.id }, guest.cookie);
    expect(answer.status).toBe(303);
    const left = await dump();
    expect(left.includes('Vanishing')).toBe(false);
    expect(left.includes(guest.id)).toBe(false);
    const gone = await app.get(`/r/${guest.token}`, guest.cookie);
    expect(gone.status).toBe(404);
    expect(gone.body.includes('Page not found')).toBe(true);
  });
});

describe('questions', () => {
  test('belong to the host of this event only', async () => {
    const [party, other] = [await app.invite({}, QUESTIONS), await app.invite({}, QUESTIONS)];
    const guest = await app.respond(party.address);
    const first = idOf(party.questions, 0);
    for (const cookie of ['', other.cookie, guest.cookie, `host_token=${guest.token}`]) {
      for (const answer of [
        await save(party, {}, cookie),
        await save(party, { replaces: first }, cookie),
        await move(party, first, '3', cookie),
        await remove(party, first, cookie),
        await app.post(`${party.address}/host?/close`, {}, cookie),
        await app.get(`${party.address}/host/questions`, cookie),
        await app.get(`${party.address}/host/questions?edit=${first}`, cookie),
        await app.get(`${party.address}/host/questions/delete?id=${first}`, cookie)
      ]) {
        expect(answer.status).toBe(404);
        expect(answer.body).not.toContain('How do you travel?');
      }
    }
    expect(await app.questionsOf(party)).toEqual(party.questions);
    expect((await app.readEvent(party)).responsesClosedAt).toBeNull();
  });

  test('of another event are neither changed, moved nor deleted', async () => {
    const [party, other] = [await app.invite({}, QUESTIONS), await app.invite({}, QUESTIONS)];
    const foreign = idOf(other.questions, 0);
    expect((await save(party, { replaces: foreign })).status).toBe(409);
    // Its ID as the one of a new question touches nothing either.
    await save(party, { id: foreign, label: 'Own' });
    expect((await move(party, foreign, '2')).status).toBe(303);
    expect((await remove(party, foreign)).status).toBe(303);
    const page = await app.get(
      `${party.address}/host/questions/delete?id=${foreign}`,
      party.cookie
    );
    expect(page.status).toBe(303);
    expect(await app.questionsOf(other)).toEqual(other.questions);
  });

  test('have limits that hold without the page', async () => {
    const party = await app.invite();
    const options = (count: number) => Array.from({ length: count }, (_, i) => `O${i}`).join('\n');
    const wrong: Record<string, string>[] = [
      ...['', 'Text', 'file', '__proto__', TOO_MUCH, SCRIPT].map((type) => ({ type })),
      ...['', ' \u200b', 'x'.repeat(201), TOO_MUCH].map((label) => ({ label })),
      ...['', 'One', options(9), `${'x'.repeat(81)}\nTwo`, 'Same\nSame', TOO_MUCH].map((text) => ({
        ...{ type: 'choice', options: text }
      }))
    ];
    for (const [index, fields] of wrong.entries()) {
      const { status, body } = await save(party, fields);
      expect({ index, status }).toEqual({ index, status: 400 });
      expect(body.includes('<script>alert')).toBe(false);
      expect(body.length).toBeLessThan(40_000);
    }
    for (const id of ['', 'x', "' or 1=1"]) {
      expect((await save(party, { id })).status).toBe(400);
      expect((await save(party, { replaces: id })).status).toBe(400);
    }
    expect(await app.questionsOf(party)).toEqual([]);
    for (const [id, place] of [
      ...(['', 'x'] as const).map((id) => [id, '1'] as const),
      ...(['', '-1', '1.5', 'x', '1e9'] as const).map((place) => [randomUUID(), place] as const)
    ]) {
      expect((await move(party, id, place)).status).toBe(400);
    }
    for (const id of ['', 'x', "' or 1=1"]) {
      expect((await remove(party, encodeURIComponent(id))).status).toBe(404);
    }
  });

  test('about diets are never required, whatever is sent', async () => {
    const party = await app.invite();
    const sent = { type: 'diet', required: 'yes', label: SCRIPT };
    expect((await save(party, sent)).status).toBe(303);
    const [diet] = await app.questionsOf(party);
    expect(diet).toMatchObject({
      ...{ type: 'diet', required: false, label: 'Allergies and dietary wishes', options: null }
    });
    // Neither later, nor in the place of one that was required.
    await save(party, { ...sent, replaces: diet?.id ?? '' });
    await remove(party, diet?.id ?? '');
    expect((await save(party, { label: 'First', required: 'yes' })).status).toBe(303);
    const [first] = await app.questionsOf(party);
    expect(first?.required).toBe(true);
    expect((await save(party, { ...sent, replaces: first?.id ?? '' })).status).toBe(303);
    expect(await app.questionsOf(party)).toMatchObject([{ type: 'diet', required: false }]);
    expect((await app.respond(party.address)).status).toBe(303);
    await expect(app.query('update question set required = true')).rejects.toMatchObject({
      code: '23514'
    });
  });

  test('are only changed by a form of the app', async () => {
    const party = await app.invite({}, QUESTIONS);
    const first = idOf(party.questions, 0);
    const paths = [
      ...[`/host/questions?/save`, `/host/questions?/move`, '/host?/close', '/host?/reopen'],
      `/host/questions/delete?id=${first}`
    ];
    const fields = {
      ...{ id: first, place: '2', type: 'text', label: 'Foreign', warned: 'yes' }
    };
    for (const path of paths) {
      for (const origin of ['https://other.example', 'null']) {
        const answer = await app.post(party.address + path, fields, party.cookie, origin);
        expect(answer.status).toBe(403);
      }
      const query = new URLSearchParams(fields).toString();
      const separator = path.includes('?') ? '&' : '?';
      await app.get(`${party.address}${path}${separator}${query}`, party.cookie);
    }
    expect(await app.questionsOf(party)).toEqual(party.questions);
    expect((await app.readEvent(party)).responsesClosedAt).toBeNull();
  });
});

test('the settings of an event only take what they offer', async () => {
  const party = await app.invite();
  const before = await app.readEvent(party);
  const start = inDays(20).toISOString().slice(0, 10);
  const edit = async (fields: Record<string, string>) =>
    app.post(
      `${party.address}/host/edit`,
      {
        ...{ of: 'published', title: 'Party', host_name: 'Kim', locale: 'en-GB' },
        ...(await app.statesOf(party.address)),
        ...{ start_date: start, start_time: '18:00', time_zone: 'Europe/Zurich' },
        ...{ max_companions: '3', ...fields }
      },
      party.cookie
    );
  for (const [index, fields] of [
    ...['x', '2027-02-30', '0000-00-00', '2020-01-01', '2999-01-01', TOO_MUCH, SCRIPT].map(
      (rsvp_date) => ({ rsvp_date })
    ),
    ...['', 'yes', 'No', '__proto__', TOO_MUCH, SCRIPT].map((silence_means) => ({
      silence_means
    })),
    { silence_means: 'no', rsvp_date: '' }
  ].entries()) {
    const { status, body } = await edit(fields);
    expect({ index, status }).toEqual({ index, status: 400 });
    expect(body.includes('<script>alert')).toBe(false);
  }
  expect(await app.readEvent(party)).toEqual(before);
  // Silence means nothing without a deadline, also when the form does not name one.
  expect((await edit({ silence_means: 'no' })).status).toBe(303);
  expect((await app.readEvent(party)).silenceMeans).toBe('open');
});

test('nothing unexpected has happened, and the log names nobody', () => {
  expect(app.output()).toContain('Listening on');
  expect(app.output()).not.toMatch(/Unexpected error|Hidden|Vanishing|Mia/);
});
