import { chmodSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, afterEach, describe, expect, test } from 'vitest';
import { formatEventDate } from '#lib/event-time.ts';
import { newToken } from '#lib/server/token.ts';
import { useFolder } from '../folder.ts';
import { request } from '../http.ts';
import { DAY, inDays, ORIGIN, useParty, type Party } from '../party.ts';
import { photo, upload } from '../pictures.ts';

// What chats learn about an invitation, and what happens while its picture is made. An assertion
// that fails prints its values. So none of them contains a token.

const folder = useFolder();
const app = useParty(
  19,
  () => ({ DATA_DIR: folder.path, BODY_SIZE_LIMIT: '12M' }),
  new URL('./slow-pictures-probe.ts', import.meta.url)
);
const wishFile = `${folder.path}-wish`;
const wish = (text: string) => writeFileSync(wishFile, text);
afterAll(() => rmSync(wishFile, { force: true }));

/** At noon, so that it is the same day for everybody here. */
const START = new Date(`${inDays(40).toISOString().slice(0, 10)}T12:00:00Z`);
const dayOf = (instant: Date) => instant.toISOString().slice(0, 10);
const NEXT_DAY = dayOf(new Date(START.getTime() + DAY));
const dateIn = (locale: string) => formatEventDate(START, 'Europe/Zurich', locale);
const PLACE = {
  locationName: 'Secret garden',
  address: 'Hidden street 12',
  description: 'Password'
};
const draftOf = (values: Parameters<typeof app.invite>[0] = {}) =>
  app.invite({ status: 'draft', startsAt: START, ...PLACE, ...values });
const publish = (party: Party, language = 'en') =>
  request(app.port(), {
    ...{ method: 'POST', path: `${party.address}/host/preview`, body: '' },
    headers: {
      ...{ origin: ORIGIN, cookie: party.cookie, 'accept-language': language },
      ...{ accept: 'text/html', 'content-type': 'application/x-www-form-urlencoded' }
    }
  });
const published = async (values: Parameters<typeof app.invite>[0] = {}) => {
  const party = await draftOf(values);
  expect((await publish(party)).status).toBe(303);
  return party;
};
/** The form to edit an event, with everything that it contains. */
const edit = async (party: Party, values: Record<string, string> = {}) => {
  const { title, hostName } = await app.readEvent(party);
  return app.post(
    `${party.address}/host/edit`,
    {
      ...(await app.statesOf(party.address)),
      ...{ of: 'published', title, host_name: hostName, time_zone: 'Europe/Zurich' },
      ...{ locale: 'en-GB', start_date: dayOf(START), start_time: '12:00', max_companions: '3' },
      ...{ theme: 'plakat', theme_variant: '1', ...values }
    },
    party.cookie
  );
};

const headOf = (body: string) => body.slice(0, body.indexOf('</head>'));
/** What chats read, by its name. */
const chatOf = (body: string) =>
  Object.fromEntries(
    [...headOf(body).matchAll(/<meta property="([^"]*)" content="([^"]*)"/g)].map(
      ([, name = '', content = '']) => [name, content] as const
    )
  );
const read = async (party: Party, language = 'en') =>
  chatOf((await app.get(party.address, '', language)).body);
const imageOf = async (party: Party) => {
  const address = (await read(party))['og:image'] ?? '';
  expect(address.startsWith(`${ORIGIN}/`)).toBe(true);
  return address.slice(ORIGIN.length);
};
const READY = /^\/_app\/immutable\/assets\/(plakat|papiergarten|briefkarte)-[123]\.[\w-]+\.jpg$/;
const OWN = /^\/e\/[\w-]+\/preview\/[\da-f-]{36}\.jpg$/;
const starts = (from = 0) => app.output().slice(from).split('A process for a picture').length - 1;
const files = () => folder.files();

afterEach(async () => {
  wish('');
  await app.query('delete from event');
  await app.query('delete from file_deletion');
  for (const name of files()) rmSync(path.join(folder.path, name));
});

describe('what chats read', () => {
  test('are title, date, host and full addresses, but nothing of the place', async () => {
    const party = await published({ title: 'Summer', hostName: 'Ada' });
    const { body } = await app.get(party.address);
    const { 'og:image': image, ...texts } = chatOf(body);
    expect(texts).toEqual({
      'og:title': 'Summer',
      'og:description': `${dateIn('en-GB')}. Hosted by Ada`,
      'og:url': `${ORIGIN}${party.address}`,
      'og:image:width': '1200',
      'og:image:height': '630'
    });
    expect(image?.slice(ORIGIN.length)).toMatch(OWN);
    for (const text of Object.values(PLACE)) {
      expect(body).toContain(text);
      expect(headOf(body)).not.toContain(text);
    }
    // Neither do the names of the files, or the address of the picture.
    expect(files()).toHaveLength(1);
    expect(files()[0]).toMatch(/^[\da-f]{32}-1200\.jpg$/);
    expect(image).not.toMatch(/summer|ada|garden|street|20\d\d-/i);
  });

  test('are in the language of the event, whoever publishes it and whoever asks', async () => {
    for (const [locale, description, language] of [
      ['en-GB', `${dateIn('en-GB')}. Hosted by Ada`, 'de'],
      ['de-CH', `${dateIn('de-CH')}. Es lädt ein: Ada`, 'en']
    ] as const) {
      const party = await draftOf({ locale, hostName: 'Ada' });
      expect((await publish(party, language)).status).toBe(303);
      // What a visitor has chosen, for the app and for this invitation.
      const other = locale === 'en-GB' ? 'de-CH' : 'en-GB';
      const cookie = `locale=${other}; invitation_locale=${other}`;
      for (const answer of [
        await app.get(party.address, '', language),
        await app.get(party.address, cookie, language)
      ]) {
        expect(chatOf(answer.body)['og:description']).toBe(description);
      }
    }
  });

  test('a title is always text', async () => {
    const title = '"><script>alert(1)</script>&amp;</title>\u202e</head>';
    const party = await published({ title });
    const { status, body } = await app.get(party.address);
    expect(status).toBe(200);
    expect(body).not.toContain('<script>alert(1)');
    expect(body.split('</head>')).toHaveLength(2);
    expect(await imageOf(party)).toMatch(OWN);
  });

  test('are on no page but the invitation', async () => {
    const party = await published();
    const draft = await draftOf();
    const guest = await app.respond(party.address);
    const pages: [string, string?][] = [
      ...['', '/edit', '/image', '/questions', '/guests', '/delete', '/cancel'].map(
        (page): [string, string] => [`${party.address}/host${page}`, party.cookie]
      ),
      [`${draft.address}/host/preview`, draft.cookie],
      [draft.address],
      [draft.address, draft.cookie],
      [`${party.address}/reply`, guest.cookie],
      [`${party.address}/reply/delete`, guest.cookie],
      [`${party.address}/reply`],
      [`/h/${party.token}`],
      [`/h/${newToken()}`],
      [`/r/${guest.token}`],
      [`/a/${newToken()}`],
      ['/e/unknown'],
      ['/new'],
      ['/']
    ];
    for (const [index, [address, cookie]] of pages.entries()) {
      const { body } = await app.get(address, cookie);
      // Not the address, because it may contain a token.
      expect(body.includes('og:'), `page ${index}`).toBe(false);
    }
  });

  test('the answer keeps its protection', async () => {
    const party = await published();
    const page = await app.get(party.address);
    const image = await app.get(await imageOf(party));
    for (const { headers } of [page, image]) {
      expect(headers).toMatchObject({
        ...{ 'referrer-policy': 'origin', 'x-robots-tag': 'noindex' },
        'cache-control': expect.stringContaining('no-store') as string
      });
    }
    expect(page.headers['content-security-policy']).toContain("default-src 'none'");
    expect(image.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('the picture', () => {
  test('is there as soon as the host has published, for everybody with the address', async () => {
    const party = await published({ title: 'Summer' });
    const answer = await app.get(await imageOf(party));
    expect([answer.status, answer.headers['content-type']]).toEqual([200, 'image/jpeg']);
    expect(answer.headers['set-cookie']).toBeUndefined();
    const { width, height, format } = await sharp(answer.bytes).metadata();
    expect({ width, height, format }).toEqual({ width: 1200, height: 630, format: 'jpeg' });
    expect(answer.bytes.length).toBeLessThanOrEqual(300_000);
  });

  test('is the one of the template for an event that was published before', async () => {
    const party = await app.invite({ theme: 'briefkarte', themeVariant: 2, startsAt: START });
    const image = await imageOf(party);
    expect(image).toMatch(/^\/_app\/immutable\/assets\/briefkarte-2\./);
    expect((await app.get(image)).headers['content-type']).toBe('image/jpeg');
    // Whatever the host saves next, it gets its own. After that, the same content makes no other.
    const values = { theme: 'briefkarte', theme_variant: '2', host_name: 'Ada' };
    expect((await edit(party, values)).status).toBe(303);
    const own = await imageOf(party);
    expect(own).toMatch(OWN);
    const before = starts();
    expect((await edit(party, values)).status).toBe(303);
    expect(await imageOf(party)).toBe(own);
    expect(starts()).toBe(before);
  });

  test('is made once, however often it is asked for', async () => {
    const party = await published();
    const image = await imageOf(party);
    const [before, name] = [starts(), files()];
    const answers = await Promise.all(Array.from({ length: 100 }, () => app.get(image)));
    expect(new Set(answers.map(({ status }) => status))).toEqual(new Set([200]));
    expect(new Set(answers.map(({ bytes }) => bytes.toString('base64'))).size).toBe(1);
    await Promise.all(Array.from({ length: 20 }, () => app.get(party.address)));
    expect(starts()).toBe(before);
    expect(files()).toEqual(name);
  });

  test('changes with what it shows, and the old address leads nowhere', async () => {
    const party = await published();
    let old = await imageOf(party);
    for (const values of [
      { title: 'Other' },
      { title: 'Other', start_date: NEXT_DAY },
      { title: 'Other', start_date: NEXT_DAY, theme: 'papiergarten' },
      { title: 'Other', start_date: NEXT_DAY, theme: 'papiergarten', theme_variant: '3' }
    ] as Record<string, string>[]) {
      expect((await edit(party, values)).status).toBe(303);
      const image = await imageOf(party);
      expect(image).toMatch(OWN);
      expect(image).not.toBe(old);
      expect((await app.get(old)).status).toBe(404);
      await expect.poll(files).toHaveLength(1);
      // The same form once more changes nothing.
      const before = starts();
      expect((await edit(party, values)).status).toBe(303);
      expect(await imageOf(party)).toBe(image);
      expect(starts()).toBe(before);
      old = image;
    }
  });

  test('shows the own picture of the host, until that is removed', async () => {
    const party = await published();
    const without = (await app.get(await imageOf(party))).bytes;
    const send = (fields: Record<string, string>, picture?: Buffer) =>
      upload(app.port(), party.address, {
        ...{ cookie: party.cookie, origin: ORIGIN, fields },
        ...(picture && { picture })
      });
    expect((await send({}, await photo())).status).toBe(303);
    const image = await imageOf(party);
    const withPhoto = (await app.get(image)).bytes;
    expect(withPhoto.equals(without)).toBe(false);
    const [stored] = await app.query<{ id: string }>(`select id from asset where kind = 'picture'`);
    const id = stored?.id ?? '';
    // Another description is not visible in it, another part of the photo is.
    expect((await send({ id, alt: 'Cake', focus: 'center' })).status).toBe(303);
    expect(await imageOf(party)).toBe(image);
    expect((await send({ id, alt: 'Cake', focus: 'top' })).status).toBe(303);
    expect(await imageOf(party)).not.toBe(image);

    // Also after the event is over: nobody can see the photo any more.
    await app.set(party, { startsAt: inDays(-1) });
    const last = await imageOf(party);
    expect(
      (await app.post(`${party.address}/host/image?/remove`, { id }, party.cookie)).status
    ).toBe(303);
    expect((await app.get(last)).status).toBe(404);
    expect(await imageOf(party)).toMatch(OWN);
    await expect.poll(files).toHaveLength(1);
  });

  test('stays as it is for a cancelled and for a past event', async () => {
    const party = await published();
    const image = await imageOf(party);
    for (const over of [{ status: 'cancelled' }, { startsAt: inDays(-1) }] as const) {
      await app.set(party, over);
      expect(await imageOf(party)).toBe(image);
      expect((await app.get(image)).status).toBe(200);
    }
    await app.set(party, { deleteAfter: inDays(-1) });
    expect((await app.get(image)).status).toBe(404);
  });

  test('is not found under any other address, and all answers look the same', async () => {
    const [party, other] = [await published(), await published()];
    const image = await imageOf(party);
    const id = image.split('/').at(-1) ?? '';
    const answers = await Promise.all(
      [
        `${other.address}/preview/${id}`,
        `/e/unknown/preview/${id}`,
        `${party.address}/preview/00000000-0000-4000-8000-000000000000.jpg`,
        `${party.address}/preview/x.jpg`,
        `${party.address}/preview/..%2f..%2fetc.jpg`,
        `${party.address}/image/${id.replace('.jpg', '')}/800`
      ].map((address) => app.get(address, party.cookie))
    );
    for (const { status, body, headers } of answers) {
      expect([status, body, headers['content-type']]).toEqual([
        ...[404, 'Not Found', 'text/plain; charset=utf-8']
      ]);
    }
  });

  test.each([
    ['emojis', 'Lena \u{1F389} wird 40 \u{1F1E8}\u{1F1ED}', OWN],
    ['nothing but emojis', '\u{1F389}\u{1F382}', READY],
    ['Cyrillic letters', 'День рождения', READY],
    ['Arabic letters', 'عيد ميلاد سعيد', READY],
    ['one word of 120 characters', 'Sommerfest'.repeat(12), OWN],
    ['many marks', `Fest${'\u0301'.repeat(100)}`, /./],
    ['markup', '<svg onload="alert(1)"><image href="https://a.example/x.png"/>', OWN],
    ['hidden characters', 'A\u202eB\u200b\u2066C\u00ad\ufeff', OWN]
  ])('a title with %s publishes without an error', async (_, title, image) => {
    const from = app.output().length;
    const party = await published({ title });
    expect(await imageOf(party)).toMatch(image);
    expect((await app.get(await imageOf(party))).status).toBe(200);
    expect(app.output().slice(from)).not.toContain('could not be made');
  });
});

describe('when it cannot be made at once', () => {
  test('the event is published all the same, and the log says so once without data', async () => {
    wish('fail');
    const from = app.output().length;
    const party = await published({ title: 'Quiet summer' });
    expect(await imageOf(party)).toMatch(READY);
    const lines = app.output().slice(from).split('\n');
    expect(lines.filter((line) => line.includes('for chats could not be made'))).toEqual([
      'A picture for chats could not be made (exit code 3)'
    ]);
    expect(app.output()).not.toContain('Quiet summer');
    expect(app.output()).not.toContain(party.publicId);
    expect(files()).toEqual([]);
    // The next saving makes up for it, also with the same content.
    wish('');
    await edit(party);
    expect(await imageOf(party)).toMatch(OWN);
  });

  test('the host waits some seconds at most, and the picture follows', async () => {
    wish('7000');
    const before = performance.now();
    const party = await published();
    const seconds = (performance.now() - before) / 1000;
    expect(seconds).toBeGreaterThan(4.5);
    expect(seconds).toBeLessThan(6.5);
    expect(await imageOf(party)).toMatch(READY);
    await expect.poll(() => imageOf(party), { timeout: 20_000 }).toMatch(OWN);
  });

  test('an upload that is stored leaves its place before the picture for chats is made', async () => {
    const send = ({ address, cookie }: Party, fields: Record<string, string>, picture?: Buffer) =>
      upload(app.port(), address, {
        ...{ cookie, origin: ORIGIN, fields },
        ...(picture && { picture })
      });
    const picture = await photo();
    const parties: Party[] = [];
    for (let index = 0; index < 4; index++) {
      const party = await app.invite();
      expect((await send(party, {}, picture)).status).toBe(303);
      parties.push(party);
    }
    const last = await app.invite();
    const idOf = async ({ id }: Party) =>
      (
        await app.query<{ id: string }>(
          `select id from asset where event_id = $1 and kind = 'picture'`,
          [id]
        )
      )[0]?.id ?? '';
    wish('8000');
    const answers = parties.map(async (party) =>
      send(party, { id: await idOf(party), focus: 'top' })
    );
    await expect.poll(() => app.query(`select 1 from asset where focus = 'top'`)).toHaveLength(4);
    // There are four places. The next form is read at once, and says that no picture is chosen.
    const before = performance.now();
    expect((await send(last, {})).status).toBe(400);
    expect(performance.now() - before).toBeLessThan(2_000);
    for (const { status } of await Promise.all(answers)) expect(status).toBe(303);
  }, 60_000);

  test('changes at the same moment end with one picture of the last state', async () => {
    const party = await published();
    wish('300');
    const titles = ['One', 'Two', 'Three', 'Four', 'Five'];
    /** Whoever was too late sees the new state, and saves again. */
    const save = async (title: string) => {
      const answers = [];
      do answers.push((await edit(party, { title })).status);
      while (answers.at(-1) === 409 && answers.length < 20);
      return answers;
    };
    const answers = await Promise.all(titles.map(save));
    for (const statuses of answers) expect(statuses.at(-1)).toBe(303);
    expect(answers.flat()).toContain(409);
    const image = await imageOf(party);
    expect(image).toMatch(OWN);
    await expect.poll(files, { timeout: 20_000 }).toHaveLength(1);
    await expect.poll(() => app.query('select 1 from file_deletion')).toEqual([]);
    // An event with the same title for the first time has exactly the same picture.
    const { title } = await app.readEvent(party);
    const same = await published({ title });
    const [is, should] = [await app.get(image), await app.get(await imageOf(same))];
    expect(is.bytes.equals(should.bytes)).toBe(true);
  });

  test('an event that is deleted in the meantime leaves no file', async () => {
    const party = await draftOf();
    wish('1500');
    const publishing = publish(party);
    await expect
      .poll(async () => (await app.readEvent(party)).status, { timeout: 5_000 })
      .toBe('published');
    expect((await app.post(`${party.address}/host/delete`, {}, party.cookie)).status).toBe(303);
    expect((await publishing).status).toBe(303);
    await expect.poll(files, { timeout: 20_000 }).toEqual([]);
    await expect.poll(() => app.query('select 1 from file_deletion')).toEqual([]);
    expect(await app.query('select 1 from asset')).toEqual([]);
  });

  test('a folder that takes no files keeps nobody from publishing', async () => {
    chmodSync(folder.path, 0o500);
    try {
      const party = await published();
      expect(await imageOf(party)).toMatch(READY);
      expect(app.output()).toContain('Pictures cannot be stored');
    } finally {
      chmodSync(folder.path, 0o700);
    }
  });
});

// The last test of this file, because it ends the app.
test('an app that stops in the meantime says so once, without data', async () => {
  const parties = [await draftOf({ title: 'Quiet end' }), await draftOf({ title: 'Quiet end' })];
  wish('60000');
  const from = app.output().length;
  const answers = await Promise.all(parties.map((party) => publish(party)));
  for (const { status } of answers) expect(status).toBe(303);
  await app.stop();
  const output = app.output().slice(from);
  expect(output.split('A picture for chats could not be made').length - 1).toBe(1);
  expect(output).toContain('A picture for chats could not be made (the app stopped)');
  expect(output).not.toContain('Quiet end');
  for (const { publicId } of parties) expect(output).not.toContain(publicId);
  expect(files()).toEqual([]);
}, 60_000);
