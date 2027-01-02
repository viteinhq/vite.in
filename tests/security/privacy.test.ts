import { beforeAll, describe, expect, test } from 'vitest';
import { answersTo, useParty, type Party } from '../party.ts';
import { expectedOf } from '../expected.ts';
import { personalOf } from '../personal.ts';
import { request } from '../http.ts';
import { visibleText } from '../text.ts';

// What the page about privacy says about the app, compared with what the app does.

/** The code only exists in this test. */
const CODE = 'an invented code';
const CONTACT = 'Kim Muster';
const party = useParty(19, () => ({
  ...{ RETENTION_DAYS: '45', CREATE_CODE: CODE },
  OPERATOR_CONTACT: `${CONTACT} <kim+fest@example.com>`
}));

const page = async (language = 'en', cookie = '') =>
  (await party.get('/privacy', cookie, language)).body;
/** The section below a heading, as text. */
const section = (html: string, title: string) => {
  const start = html.indexOf(`>${title}</h2>`);
  if (start < 0) throw new Error(`There is no section ${title}`);
  const end = html.indexOf('</section>', start);
  return visibleText(html.slice(start + 1, end));
};

test('names the operator, and how long this instance keeps an event', async () => {
  const html = await page();
  expect(section(html, 'Who runs this website')).toContain(CONTACT);
  expect(html).toContain('href="mailto:kim%2Bfest@example.com"');
  const deletion = section(html, 'When it is deleted');
  expect(deletion).toContain('45 days after an event');
  expect(deletion).toContain('14 days after its last change');
  expect(section(html, 'Who can see it')).toContain('The operator');
});

test.each([
  [
    'en',
    'people they expect',
    'If you keep a list of expected guests: their names',
    'Guests never'
  ],
  [
    'de',
    'die sie erwarten',
    'eine Liste der erwarteten Gäste führst: ihre Namen',
    'Gäste sehen sie nie'
  ]
])('names the list of expected guests in %s: what it contains and who sees it', async (...row) => {
  const [language, ...parts] = row;
  const text = visibleText(await page(language));
  for (const part of parts) expect(text).toContain(part);
});

test.each([
  ['en', 'names on their guest list into a new event', 'deleted together with the new event'],
  ['de', 'Namen ihrer Gästeliste in ein neues Event', 'gilt das Löschdatum des neuen Events']
])('says in %s that hosts can take over names into a new event', async (language, ...parts) => {
  const text = visibleText(await page(language));
  for (const part of parts) expect(text).toContain(part);
});

test('has the language that the visitor has chosen, like all pages but invitations', async () => {
  expect(await page('de-AT')).toContain('<html lang="de-CH">');
  expect(await page('fr')).toContain('<html lang="en-GB">');
  expect(await page('en', 'locale=de-CH')).toContain('<html lang="de-CH">');
  const { status, headers } = await party.post('/locale', { locale: 'de-CH', page: '/privacy' });
  expect({ status, location: headers.location }).toEqual({
    ...{ status: 303, location: 'https://party.example/privacy' }
  });
});

describe('the cookies', () => {
  const DAY = 24 * 60 * 60;
  /** Every cookie that the way through the app has set, with its longest time in seconds. */
  const seen = new Map<string, number | undefined>();
  const watch = <Answer extends { headers: { 'set-cookie'?: string[] } }>(answer: Answer) => {
    for (const line of answer.headers['set-cookie'] ?? []) {
      const [name = ''] = line.split('=');
      const age = /Max-Age=(\d+)/.exec(line)?.[1];
      seen.set(name, age === undefined ? undefined : Math.max(Number(age), seen.get(name) ?? 0));
    }
    return answer;
  };

  beforeAll(async () => {
    const start = new Date(Date.now() + 7 * DAY * 1000).toISOString().slice(0, 10);
    const { body } = await party.get(
      `/new?form=${crypto.randomUUID()}`,
      (await party.post('/new', { code: CODE })).headers['set-cookie']?.[0]?.split(';')[0]
    );
    const token = /name="token" value="([^"]+)"/.exec(body)?.[1] ?? '';
    watch(
      await party.post(`/new?form=${crypto.randomUUID()}`, {
        ...{ code: CODE, token, title: 'Party', host_name: 'Lena', locale: 'en-GB' },
        ...{ start_date: start, start_time: '18:00', time_zone: 'Europe/Zurich' },
        max_companions: '0'
      })
    );
    const event = await party.invite();
    watch((await party.respond(event.address)).answer);
    watch(await party.enter(event));
    watch(await expectedOf(party).paste(event, 'Ada'));
    const { token: personal } = await personalOf(party).create(event, 'Ada');
    watch(await party.get(`/p/${personal}`));
    watch(await party.post('/locale', { locale: 'de-CH', page: '/' }));
    watch(await party.post('/locale', { locale: 'de-CH', page: event.address }));
  });

  test('are all on the page, and the page names no other', async () => {
    const names = [...(await page()).matchAll(/<dt[^>]*><code[^>]*>([\w-]+)<\/code>/g)].map(
      ([, name]) => name
    );
    expect(seen.size).toBe(8);
    expect(names.sort()).toEqual([...seen.keys()].sort());
  });

  test('last as long as it says', async () => {
    const html = await page();
    const about = (name: string) => {
      const start = html.indexOf(`>${name}</code>`);
      const end = html.indexOf('<dt', start);
      return visibleText(html.slice(start, end < 0 ? html.indexOf('</dl>', start) : end));
    };
    const days = (name: string) => Math.round((seen.get(name) ?? 0) / DAY);
    // The test for its longest time is `links.test.ts`.
    for (const name of ['host_token', 'response_token', 'personal_token']) {
      expect(about(name)).toContain('Until the event is deleted, at most 400 days');
    }
    expect(days('create_access')).toBe(30);
    expect(about('create_access')).toContain('30 days');
    for (const name of ['locale', 'invitation_locale']) {
      expect(days(name)).toBe(400);
      expect(about(name)).toContain('400 days');
    }
    expect(seen.get('host_done')).toBe(60);
    expect(about('host_done')).toContain('one minute');
    expect(seen.get('draft_form')).toBeUndefined();
    expect(about('draft_form')).toContain('Until you close the browser');
  });
});

test('neither the database nor the log contains where a visitor comes from', async () => {
  const event = await party.invite({}, [{ type: 'diet' }]);
  const marks = {
    ...{ 'user-agent': 'Unusual browser 1', referer: 'https://chat.example/unusual' },
    ...{ 'x-forwarded-for': '203.0.113.77', forwarded: 'for=203.0.113.78' }
  };
  const states = await party.statesOf(event.address);
  const fields = {
    ...{ ...states, token: 'A'.repeat(43), name: 'Unusual guest', status: 'yes' },
    ...answersTo(event.questions, 'Unusual diet')
  };
  const { status } = await request(party.port(), {
    ...{ method: 'POST', path: event.address, body: new URLSearchParams(fields).toString() },
    headers: {
      ...{
        accept: 'text/html',
        origin: 'https://party.example',
        'content-type': 'application/x-www-form-urlencoded'
      },
      ...marks
    }
  });
  expect(status).toBe(303);
  const tables = await party.query<{ content: string }>(
    `select query_to_xml(format('select * from %I.%I', table_schema, table_name), true, false, '')::text as content
     from information_schema.tables
     where table_schema not in ('pg_catalog', 'information_schema') and table_type = 'BASE TABLE'`
  );
  const content = tables.map((table) => table.content).join('\n');
  expect(content).toContain('Unusual guest');
  expect(content).toContain('Unusual diet');
  expect(content).not.toMatch(/Unusual browser|chat\.example|203\.0\.113|127\.0\.0\.1/);
  expect(party.output()).not.toMatch(/Unusual|chat\.example|203\.0\.113/);
});

describe('every page leads to it', () => {
  let event: Party;
  beforeAll(async () => {
    event = await party.invite({ locale: 'de-CH' });
  });

  test('in a new tab, in the language of the page', async () => {
    const guest = await party.respond(event.address);
    const pages = [
      ...[await party.get('/'), await party.get('/privacy'), await party.get('/deleted')],
      ...[await party.get(`/new?form=${crypto.randomUUID()}`), await party.get('/nothing')],
      ...[await party.get(`/h/${'A'.repeat(43)}`), await party.get('/e/unknown')],
      await party.get(event.address),
      await party.get(`${event.address}/reply`, guest.cookie),
      ...(await Promise.all(
        [
          '',
          '/guests',
          '/guests/new',
          '/guests/certain',
          '/missing',
          '/expected',
          '/expected/add',
          '/edit',
          '/image',
          '/questions',
          '/cancel',
          '/delete'
        ].map((name) => party.get(`${event.address}/host${name}`, event.cookie))
      ))
    ];
    for (const { body } of pages) {
      const footer = body.slice(body.lastIndexOf('<footer'));
      const [link = '', label] =
        /<a [^>]*href="[./]*\/privacy"[^>]*>\s*([^<]*?)\s*<\/a>/.exec(footer) ?? [];
      expect(link).toContain('target="_blank"');
      expect(label).toBe(body.includes('<html lang="de-CH">') ? 'Datenschutz' : 'Privacy');
    }
  });
});

test.each([
  ['en', 'which entry on their list your response belongs to', 'Only people with the host link'],
  ['de', 'zu welchem Eintrag auf ihrer Liste deine Antwort', 'mit dem Gastgeberlink']
])('tells guests in %s that hosts assign their responses', async (language, ...parts) => {
  const text = visibleText(await page(language));
  for (const part of parts) expect(text).toContain(part);
});

test.each([
  ['en', 'when they have last reminded you', 'when you last noted a reminder'],
  ['de', 'wann sie dich zuletzt erinnert haben', 'wann du zuletzt eine Erinnerung vermerkt hast']
])('says in %s that hosts can note a reminder', async (language, ...parts) => {
  const text = visibleText(await page(language));
  for (const part of parts) expect(text).toContain(part);
});

describe('expected guests', () => {
  test.each([
    ['de', 'die Liste der erwarteten Gäste', /Listen mit Antworten oder erwarteten Gästen/],
    ['en', 'the list of expected guests', /lists of responses or expected guests/]
  ])('are named before an event is deleted, and beside other downloads: %s', async (...given) => {
    const [language, list, downloads] = given;
    const invited = await party.invite();
    const asked = await party.get(`${invited.address}/host/delete`, invited.cookie, language);
    expect(visibleText(asked.body)).toContain(list);
    expect(visibleText((await party.get('/privacy', '', language)).body)).toMatch(downloads);
  });
});

describe('an instance without a contact and without the note about the project', () => {
  const plain = useParty(19, () => ({ POWERED_BY: 'off' }));

  test('sends its visitors to whoever has invited them, and names no project', async () => {
    const { body } = await plain.get('/privacy');
    const operator = section(body, 'Who runs this website');
    expect(operator).toContain('Ask the person who has invited you');
    expect(section(body, 'When it is deleted')).toContain('30 days after an event');
    expect(section(body, 'What this app cannot know')).not.toContain('GitHub');
    expect(section(await page(), 'What this app cannot know')).toContain('GitHub');
  });
});
