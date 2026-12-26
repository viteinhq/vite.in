import { readFile } from 'node:fs/promises';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { parse } from 'csv-parse/sync';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { listGuests, summarizeAnswers } from '#lib/server/db/guests.ts';
import { changeResponse, createResponse, type ResponseInput } from '#lib/server/db/responses.ts';
import { stateOf } from '#lib/server/response-state.ts';
import { newToken } from '#lib/server/token.ts';
import { newResponseInput } from '../response.ts';
import { createEvent, databaseUrl, expectRow, openGuests, responses } from './event.ts';
import { findOverflow } from './overflow.ts';

// Package 1.5: the numbers and the list of a host, entries, corrections, and the file.

const DAY = 24 * 60 * 60 * 1000;
const LONG = 'Donaudampfschifffahrtsgesellschaft';
const hasScripts = () => test.info().project.use.javaScriptEnabled !== false;
/** Without this, a test can be faster than the scripts of a page that has some. */
const settle = async (page: Page) => {
  if (hasScripts()) await expect(page.locator('#svelte-announcer')).toHaveCount(1);
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const choose = (page: Page, name: string) =>
  page.locator('.status').getByLabel(name, { exact: true }).check();
const count = (page: Page, name: string) => page.getByRole('spinbutton', { name, exact: true });

const withDatabase = async <Result>(work: (db: NodePgDatabase, pool: Pool) => Promise<Result>) => {
  const pool = new Pool({ connectionString: databaseUrl() });
  try {
    return await work(drizzle({ client: pool }), pool);
  } finally {
    await pool.end();
  }
};

const QUESTIONS = [
  ['How do you travel?', 'text', null, false],
  ['What do you bring?', 'choice', ['Cake', 'Salad'], true],
  ['Do you stay?', 'yes_no', null, false]
] as const;

/** Creates an event with three questions. */
async function createParty(values: Parameters<typeof createEvent>[0] = {}) {
  const event = await createEvent({
    ...{ title: 'Summer party', theme: 'plakat', locale: 'en-GB', maxCompanions: 3 },
    ...{ startsAt: new Date(Date.now() + 20 * DAY), ...values }
  });
  const publicId = event.invitation.slice('/e/'.length);
  const [id = '', ...questions] = await withDatabase(async (_, pool) => {
    const ids: string[] = [];
    const found = await pool.query<{ id: string }>('select id from event where public_id = $1', [
      publicId
    ]);
    ids.push(found.rows[0]?.id ?? '');
    for (const [index, question] of QUESTIONS.entries()) {
      const added = await pool.query<{ id: string }>(
        `insert into question (event_id, label, type, options, required, position)
         values ($1, $2, $3, $4, $5, $6) returning id`,
        [ids[0], ...question, index + 1]
      );
      ids.push(added.rows[0]?.id ?? '');
    }
    return ids;
  });
  /** Stores a response as from a guest. */
  const respond = async (values: Partial<ResponseInput>, given: string[] = []) => {
    const token = newToken();
    const answers = Object.fromEntries(
      given.map((value, index) => [questions[index] ?? '', value]).filter(([, value]) => value)
    ) as Record<string, string>;
    const input = newResponseInput({ ...values, answers });
    const stored = await withDatabase((db) => createResponse(db, publicId, token, input));
    if (typeof stored !== 'object') throw new Error(`The response was not stored: ${stored}`);
    return { token, id: stored.id, input };
  };
  /** Changes a response past the pages, as from another device of the guest. */
  const change = (
    guest: { token: string; id: string; input: ResponseInput },
    values: Partial<ResponseInput>
  ) =>
    withDatabase(async (db) => {
      const next = { ...guest.input, ...values };
      const result = await changeResponse(
        ...([db, publicId, guest.token, guest.id, next, stateOf(guest.input)] as const)
      );
      expect(result).toBe('changed');
    });
  return { ...event, id, questions, respond, change };
}

const download = async (page: Page, name: string) => {
  const started = page.waitForEvent('download');
  await link(page, name).click();
  const file = await started;
  return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'utf8') };
};

/** Persons who come, who may come, and responses. All written down by hand in the test. */
interface Expected {
  /** Adults and children. */
  yes: [number, number];
  maybe: [number, number];
  /** Responses: yes, maybe, no. */
  responses: [number, number, number];
  /** For each guest what the list says: status and persons. */
  list: Record<string, string>;
}

const people = ([adults, children]: [number, number]) =>
  `${adults} ${adults === 1 ? 'adult' : 'adults'}, ${children} ${children === 1 ? 'child' : 'children'}`;

/** Compares numbers, filters, list and file with what is expected. */
async function compare(page: Page, { yes, maybe, responses: sent, list }: Expected) {
  const figures = page.locator('.key-figure');
  await expect(figures.locator('.main strong')).toHaveText(String(yes[0] + yes[1]));
  await expect(figures.locator('.main .line')).toHaveText(['are coming', people(yes)]);
  await expect(figures.getByRole('listitem')).toHaveText([
    `${maybe[0] + maybe[1]} maybe (${people(maybe)})`,
    `${sent[2]} declined`
  ]);
  const all = sent[0] + sent[1] + sent[2];
  const filters = page.getByRole('navigation', { name: 'Filter by response' }).getByRole('link');
  await expect(filters).toHaveText([
    ...[`All (${all})`, `Yes (${sent[0]})`, `Maybe (${sent[1]})`, `No (${sent[2]})`]
  ]);
  const rows = await responses(page).evaluateAll((items) =>
    items.map((item) => {
      const text = (selector: string) => item.querySelector(selector)?.textContent ?? '';
      return [text('strong'), `${text('.status')}: ${text('.detail').split('\n')[0]}`];
    })
  );
  expect(rows).toHaveLength(all);
  expect(Object.fromEntries(rows)).toEqual(list);

  const { text } = await download(page, 'Download CSV');
  const persons = parse<Record<string, string>>(text, { bom: true, columns: true });
  const counted = (status: string) =>
    ['Adult', 'Child'].map(
      (age) => persons.filter((it) => it.Coming === status && it['Adult or child'] === age).length
    );
  expect(counted('Yes')).toEqual(yes);
  expect(counted('Maybe')).toEqual(maybe);
  const own = persons.filter((it) => it['Companion of'] === '');
  expect(own.map((it) => it.Name).sort()).toEqual(Object.keys(list).sort());
  expect(['Yes', 'Maybe', 'No'].map((it) => own.filter((row) => row.Coming === it).length)).toEqual(
    sent
  );
  return persons;
}

test.describe('the list of a host', () => {
  test.use({ locale: 'en-GB' });

  test('says the same as the numbers and the file, after every change', async ({ page }) => {
    const party = await createParty({ rsvpDate: '2026-12-31' });
    const ada = await party.respond(
      {
        ...{ guestName: 'Ada', companionAdults: 2, companionChildren: 1, note: 'We bring music' },
        ...{ adultNames: ['Bob'], childNames: ['Lea'] }
      },
      ['By train', 'Cake', 'yes']
    );
    const ben = await party.respond({ guestName: 'Ben', isChild: true }, ['', 'Salad']);
    await party.respond({ guestName: 'Cleo', status: 'maybe', companionChildren: 1 }, ['By bus']);
    await party.respond({ guestName: 'Dora', status: 'no' });
    const emil = await party.respond({ guestName: 'Emil', status: 'maybe' });
    // Ben and Emil were late.
    await withDatabase(async (_, pool) => {
      await pool.query("update event set rsvp_deadline = now() - interval '1 hour' where id = $1", [
        party.id
      ]);
      await pool.query(
        "update response set guest_status_at = now() - interval '2 hours' where event_id = $1 and id <> all($2)",
        [party.id, [ben.id, emil.id]]
      );
    });
    await openGuests(page, party.hostLink);
    const first = {
      Ada: 'Yes: 3 adults, 1 child',
      Ben: 'Yes (after the deadline): 0 adults, 1 child',
      Cleo: 'Maybe: 1 adult, 1 child',
      Dora: 'No: ',
      Emil: 'Maybe (after the deadline): '
    };
    const file = await compare(page, {
      ...{ yes: [3, 2], maybe: [2, 1], responses: [2, 2, 1], list: first }
    });
    // The whole file once. A companion stands below whoever has responded.
    const heading = [
      ...['Response no.', 'Name', 'Companion of', 'Adult or child', 'Coming'],
      ...['After the deadline', 'Added by you', 'Note'],
      ...QUESTIONS.map(([label]) => label)
    ];
    expect(file.map((row) => heading.map((name) => row[name]))).toEqual([
      ['1', 'Ada', '', 'Adult', 'Yes', '', '', 'We bring music', 'By train', 'Cake', 'Yes'],
      ['1', 'Bob', 'Ada', 'Adult', 'Yes', '', '', '', '', '', ''],
      ['1', '', 'Ada', 'Adult', 'Yes', '', '', '', '', '', ''],
      ['1', 'Lea', 'Ada', 'Child', 'Yes', '', '', '', '', '', ''],
      ['2', 'Ben', '', 'Child', 'Yes', 'Yes', '', '', '', 'Salad', ''],
      ['3', 'Cleo', '', 'Adult', 'Maybe', '', '', '', 'By bus', '', ''],
      ['3', '', 'Cleo', 'Child', 'Maybe', '', '', '', '', '', ''],
      ['4', 'Dora', '', 'Adult', 'No', '', '', '', '', '', ''],
      ['5', 'Emil', '', 'Adult', 'Maybe', 'Yes', '', '', '', '', '']
    ]);
    // What the host sees comes from the same source as these.
    expect(await withDatabase((db) => listGuests(db, party.id))).toHaveLength(5);

    // Somebody has called. The limit for guests is 3.
    await link(page, 'Add a guest').click();
    await settle(page);
    await page.getByLabel('Name', { exact: true }).fill('Rosa');
    await choose(page, 'Yes');
    await count(page, 'Adults').fill('4');
    await count(page, 'Children').fill('1');
    await button(page, 'Add a guest').click();
    await expect(page.getByRole('status')).toContainText('The guest has been added.');
    const rosa = { Rosa: 'Yes: 5 adults, 1 child' };
    await compare(page, {
      ...{ yes: [8, 3], maybe: [2, 1], responses: [3, 2, 1], list: { ...first, ...rosa } }
    });

    // Emil decides, with somebody else.
    await party.change(emil, {
      ...{ status: 'yes', companionAdults: 1, answers: { [party.questions[1] ?? '']: 'Cake' } }
    });
    await page.reload();
    const second = { ...first, ...rosa, Emil: 'Yes (after the deadline): 2 adults, 0 children' };
    await compare(page, {
      ...{ yes: [10, 3], maybe: [1, 1], responses: [4, 1, 1], list: second }
    });

    // Ada calls: nobody comes.
    await link(page, 'Correct: Ada').click();
    await settle(page);
    const warning = page.getByText('With “No”, you delete the companions');
    if (hasScripts()) await expect(warning).toBeHidden();
    await choose(page, 'No');
    await expect(warning).toBeVisible();
    await button(page, 'Save the correction').click();
    await expect(page.getByRole('status')).toContainText('The correction has been saved.');
    await compare(page, {
      ...{
        yes: [7, 2],
        maybe: [1, 1],
        responses: [3, 1, 2],
        list: { ...second, Ada: 'No: We bring music' }
      }
    });

    // Dora may come after all, with two children.
    await link(page, 'Correct: Dora').click();
    await settle(page);
    await choose(page, 'Maybe');
    await count(page, 'Children').fill('2');
    await button(page, 'Save the correction').click();
    const third = { ...second, Ada: 'No: We bring music', Dora: 'Maybe: 1 adult, 2 children' };
    await compare(page, {
      ...{ yes: [7, 2], maybe: [2, 3], responses: [3, 2, 1], list: third }
    });

    // Rosa was entered by mistake.
    await link(page, 'Remove: Rosa').click();
    await expect(page.getByText('Rosa')).toBeVisible();
    await button(page, 'Remove the response').click();
    await expect(page.getByRole('status')).toContainText('The response has been removed.');
    const left = Object.fromEntries(Object.entries(third).filter(([name]) => name !== 'Rosa'));
    const last = await compare(page, {
      ...{ yes: [2, 1], maybe: [2, 3], responses: [2, 2, 1], list: left }
    });
    // The answers of Ada are gone, and nobody became late by a correction.
    expect(last.filter((row) => row['What do you bring?']).map((row) => row.Name)).toEqual([
      ...['Ben', 'Emil']
    ]);
    const late = last.filter((row) => row['After the deadline'] === 'Yes').map((row) => row.Name);
    expect(late.filter(Boolean).sort()).toEqual(['Ben', 'Emil']);
    expect(ada.id).not.toBe('');

    // The summary counts responses, and only of those who come or may come.
    await link(page, 'Answers to questions').click();
    const tables = page.getByRole('table');
    const table = (index: number) =>
      tables
        .nth(index)
        .getByRole('row')
        .evaluateAll((rows) =>
          rows.slice(1).map((row) => [...row.children].map((cell) => cell.textContent.trim()))
        );
    expect(await table(0)).toEqual([
      ['answered', '0', '1'],
      ['not answered', '2', '1']
    ]);
    expect(await table(1)).toEqual([
      ['Cake', '1', '0'],
      ['Salad', '1', '0'],
      ['not answered', '0', '2']
    ]);
    expect(await table(2)).toEqual([
      ['Yes', '0', '0'],
      ['No', '0', '0'],
      ['not answered', '2', '2']
    ]);
    await expect(responses(page)).toHaveCount(1);
    await expectRow(responses(page), 'Cleo', 'By bus', 'Maybe');
    expect(await withDatabase((db) => summarizeAnswers(db, party.id))).toHaveLength(3);
  });

  test('filters by status, and says when nobody is left', async ({ page }) => {
    const party = await createParty();
    await party.respond({ guestName: 'Ada', status: 'no' });
    await party.respond({ guestName: 'Ben', status: 'maybe' });
    await openGuests(page, party.hostLink);
    await expect(responses(page)).toHaveCount(2);
    await link(page, 'No (1)').click();
    await expect(page).toHaveURL(/\/host\/guests\?status=no$/);
    await expect(responses(page).locator('strong')).toHaveText(['Ada']);
    await expect(link(page, 'No (1)')).toHaveAttribute('aria-current', 'page');
    await link(page, 'Yes (0)').click();
    await expect(page.getByText('No response with “Yes”.')).toBeVisible();
    await expect(responses(page)).toHaveCount(0);
    await link(page, 'All (2)').click();
    await expect(responses(page)).toHaveCount(2);
    await link(page, 'Back to your event').click();
    await expect(page.locator('.key-figure')).toHaveCount(1);
  });

  test('without responses leads to the invitation link', async ({ page }) => {
    const party = await createParty();
    await openGuests(page, party.hostLink);
    await expect(page.getByText('Nobody has responded yet.')).toBeVisible();
    await expect(page.locator('section a', { hasText: party.invitation })).toBeVisible();
    await expect(link(page, 'Download CSV')).toHaveCount(0);
  });

  test('is still there after the event is cancelled, but only to remove', async ({ page }) => {
    const party = await createParty();
    const { id } = await party.respond({ guestName: 'Ada', status: 'no' });
    await withDatabase((_, pool) =>
      pool.query("update event set status = 'cancelled' where id = $1", [party.id])
    );
    await openGuests(page, party.hostLink);
    await expect(page.getByText('The event is cancelled.')).toBeVisible();
    await expect(link(page, 'Add a guest')).toHaveCount(0);
    await expect(link(page, 'Correct: Ada')).toHaveCount(0);
    for (const path of ['new', `change?id=${id}`]) {
      await page.goto(`${party.invitation}/host/guests/${path}`);
      await expect(page.getByText('The event is cancelled.')).toBeVisible();
      await expect(page.locator('main form')).toHaveCount(0);
    }
    await link(page, 'Remove the response').click();
    await button(page, 'Remove the response').click();
    await expect(page.getByRole('status').first()).toContainText('The response has been removed.');
  });
});

test.describe('the forms of a host', () => {
  test.use({ locale: 'de-CH' });

  test('keep everything and lead to the first problem', async ({ page }) => {
    const party = await createParty();
    await openGuests(page, party.hostLink);
    await link(page, 'Gast eintragen').click();
    await settle(page);
    const name = page.getByLabel('Name', { exact: true });
    // Two texts that only the server rejects.
    await name.fill(' ');
    await choose(page, 'Vielleicht');
    await count(page, 'Erwachsene').fill('1');
    // Without scripts, this area is open already.
    if (hasScripts()) await page.locator('summary', { hasText: 'Namen angeben' }).click();
    await page.getByLabel('Namen der Erwachsenen').fill('Bob\nCem');
    await button(page, 'Gast eintragen').click();
    await expect(name).toBeFocused();
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Namen der Erwachsenen')).toHaveValue('Bob\nCem');
    await settle(page);
    await name.fill('Tante Rosa');
    await page.getByLabel('Namen der Erwachsenen').fill('Bob');
    await button(page, 'Gast eintragen').click();
    const done = page.getByRole('status');
    await expect(done).toContainText('Der Gast ist eingetragen.');
    await expect(done).toBeFocused();
    await expect(page).toHaveURL(/\/host\/guests$/);
    await expect(responses(page)).toContainText('von dir eingetragen');
    await page.reload();
    await expect(done).toHaveCount(0);

    // Back in the browser, the same form again with somebody else.
    await page.goto(`${party.invitation}/host/guests/new`);
    await settle(page);
    const key = await page.locator('input[name=key]').inputValue();
    const send = async (guest: string) => {
      await name.fill(guest);
      await choose(page, 'Ja');
      await button(page, 'Gast eintragen').click();
    };
    await send('Noah');
    await expect(responses(page)).toHaveCount(2);
    await page.goto(`${party.invitation}/host/guests/new`);
    await settle(page);
    await page.locator('input[name=key]').evaluate((field, value) => {
      (field as HTMLInputElement).value = value;
    }, key);
    await send('Lea');
    await expect(done).toContainText('Mit diesem Formular hast du schon jemanden eingetragen.');
    await expect(done).toBeFocused();
    await expect(name).toHaveValue('Lea');
    await button(page, 'Gast eintragen').click();
    await expect(responses(page)).toHaveCount(3);
  });

  test('let nobody overwrite the other, and both see why', async ({ page, browser }) => {
    const party = await createParty({ locale: 'de-CH' });
    const mia = await party.respond({ guestName: 'Mia' }, ['Mit dem Zug', 'Cake']);
    const context = await browser.newContext({
      ...{ locale: 'de-CH', javaScriptEnabled: hasScripts() },
      baseURL: new URL(test.info().project.use.baseURL ?? '').origin
    });
    try {
      const guest = await context.newPage();
      await guest.goto(`/r/${mia.token}`);
      await settle(guest);
      await openGuests(page, party.hostLink);
      await link(page, 'Korrigieren: Mia').click();
      await settle(page);

      // The guest is faster.
      await guest.getByLabel('Notiz').fill('Wir kommen später');
      await button(guest, 'Antwort ändern').click();
      await expect(responses(guest)).toContainText('Wir kommen später');
      await choose(page, 'Vielleicht');
      await count(page, 'Kinder').fill('1');
      await button(page, 'Korrektur speichern').click();
      const notice = page.getByRole('alert');
      await expect(notice).toContainText('Diese Antwort hat sich inzwischen geändert.');
      await expect(notice).toBeFocused();
      await expect(responses(page)).toContainText('Wir kommen später');
      await expect(page.locator('.status').getByLabel('Vielleicht')).toBeChecked();
      await expect(count(page, 'Kinder')).toHaveValue('1');

      // The host confirms. Now the page of the guest is outdated.
      await settle(guest);
      await button(page, 'Korrektur speichern').click();
      await expect(page.getByRole('status')).toContainText('Die Korrektur ist gespeichert.');
      await guest.getByLabel('Notiz').fill('Wir kommen früher');
      await button(guest, 'Antwort ändern').click();
      const stale = guest.getByRole('alert');
      await expect(stale).toContainText('Deine Antwort hat sich inzwischen geändert');
      await expect(stale).toBeFocused();
      await expect(guest.getByText('Zuletzt vom Gastgeber geändert.')).toBeVisible();
      await expect(responses(guest)).toContainText('Vielleicht');
      await expect(guest.getByLabel('Notiz')).toHaveValue('Wir kommen früher');
      await button(guest, 'Antwort ändern').click();
      await expect(responses(guest)).toContainText('Wir kommen früher');
      await expect(guest.getByText('Zuletzt vom Gastgeber geändert.')).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});

test('the number of guests stays in one line, however large it is', async ({ page }) => {
  for (const [guests, companions, figure] of [
    [2, 0, '2'],
    [6, 10, '66'],
    [80, 10, '880'],
    [500, 10, '5500']
  ] as const) {
    const party = await createParty();
    await withDatabase((_, pool) =>
      pool.query(
        `with added as (
           insert into response (event_id, guest_name, status, edit_token_hash)
           select $1::uuid, 'Gast', 'yes', $1::text || n from generate_series(1, $2::int) n
           returning id
         )
         insert into companion (response_id, is_child)
         select id, false from added, generate_series(1, $3::int)`,
        [party.id, guests, companions]
      )
    );
    await openGuests(page, party.hostLink);
    const strong = page.locator('.key-figure .main strong');
    await expect(strong).toHaveText(figure);
    for (const width of [320, 360, 1280]) {
      await page.setViewportSize({ width, height: 740 });
      for (const size of ['100%', '200%']) {
        expect(await findOverflow(page, size), `${figure} at ${width} and ${size}`).toEqual([]);
        const measured = await strong.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const text = range.getBoundingClientRect();
          const line = parseFloat(getComputedStyle(element).lineHeight);
          const room = element.parentElement?.getBoundingClientRect();
          return {
            lines: Math.round(element.getBoundingClientRect().height / line),
            // Some systems draw the digits a little wider.
            fits: text.width * 1.05 <= (room?.width ?? 0)
          };
        });
        expect(measured, `${figure} at ${width} and ${size}`).toEqual({ lines: 1, fits: true });
      }
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '';
      });
    }
  }
});

test.describe('the pages of the guest list', () => {
  /** Opens each page and each of its states once, with long texts. */
  async function forEachPage(page: Page, check: (name: string) => Promise<void>) {
    const party = await createParty({ rsvpDate: '2027-01-01', title: `Fest der ${LONG}` });
    const base = `${party.invitation}/host/guests`;
    await openGuests(page, party.hostLink);
    await check('empty');
    const mia = await party.respond(
      {
        ...{ guestName: LONG.repeat(2), companionAdults: 2, note: LONG.repeat(3) },
        ...{ adultNames: [LONG, 'Bob'] }
      },
      [LONG.repeat(4), 'Cake']
    );
    for (let index = 0; index < 4; index++) {
      await party.respond({ guestName: `Gast ${index}`, status: 'maybe' }, ['Mit dem Zug']);
    }
    await withDatabase((_, pool) =>
      pool.query(
        `insert into response (event_id, guest_name, status, edit_token_hash)
         select $1::uuid, 'Gast', 'yes', $1::text || n from generate_series(1, 100) n`,
        [party.id]
      )
    );
    await page.goto(base);
    await check('list');
    await page.goto(`${base}?page=2`);
    await expect(page.getByRole('navigation').last().getByRole('link')).toHaveCount(2);
    await check('second page');
    await page.goto(`${base}?status=no`);
    await check('filter without responses');
    await page.goto(`${base}/answers`);
    await check('answers');
    await page
      .getByRole('link', { name: /^(Alle|Read all) 5/ })
      .first()
      .click();
    await expect(responses(page)).toHaveCount(5);
    await check('answers to one question');
    await page.goto(`${base}/new`);
    await settle(page);
    await check('entry');
    await page.locator('input[name=name]').fill(' ');
    await page.locator('input[name=status][value=yes]').check();
    await page.locator('main form button[type=submit], main form button').last().click();
    await expect(page.locator('input[name=name]')).toHaveAttribute('aria-invalid', 'true');
    await check('entry with a problem');
    await page.goto(`${base}/change?id=${mia.id}`);
    await settle(page);
    await check('correction');
    await page.locator('input[name=status][value=no]').check();
    await check('correction with no');
    await party.change(mia, { note: null });
    await page.locator('main form button').last().click();
    await expect(page.getByRole('alert')).toBeFocused();
    await check('outdated correction');
    await page.goto(`${base}/remove?id=${mia.id}`);
    await check('removing');
    await page.locator('main form button').click();
    await expect(page.getByRole('status')).toBeFocused();
    await check('removed');
  }

  for (const locale of ['de-CH', 'en-GB']) {
    test.describe(locale, () => {
      test.use({ locale });

      test('have no known problem', async ({ page }) => {
        test.skip(!hasScripts(), 'axe needs JavaScript');
        test.setTimeout(120_000);
        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
          await forEachPage(page, async (name) => {
            const { violations } = await new AxeBuilder({ page })
              .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
              .analyze();
            expect(
              violations.map(({ id, nodes }) => [id, nodes[0]?.html]),
              `${name} ${colorScheme}`
            ).toEqual([]);
          });
        }
      });

      for (const width of [320, 360, 1280]) {
        test(`fit at ${width} pixels, also with large text`, async ({ page }) => {
          test.setTimeout(120_000);
          await page.setViewportSize({ width, height: 740 });
          await forEachPage(page, async (name) => {
            await expect(page.locator('.key-figure')).toHaveCount(
              /^(empty|list|second|filter|removed)/.test(name) ? 1 : 0
            );
            for (const size of ['100%', '200%']) {
              expect(await findOverflow(page, size), `${name} at ${size}`).toEqual([]);
            }
            await page.evaluate(() => {
              document.documentElement.style.fontSize = '';
            });
            const small = await page
              .locator(
                'main :is(button, a.standalone, a.filter, input:not([type=hidden]), textarea, select, summary)'
              )
              .evaluateAll((controls) =>
                controls
                  .map((control) => ({ box: control.getBoundingClientRect(), control }))
                  .filter(({ box }) => box.width > 0 && (box.width < 44 || box.height < 44))
                  .map(({ box, control }) => `${box.width} x ${box.height} ${control.outerHTML}`)
              );
            expect(small, name).toEqual([]);
          });
        });
      }
    });
  }
});
