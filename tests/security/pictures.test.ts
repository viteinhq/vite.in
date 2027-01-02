import { execFileSync } from 'node:child_process';
import { connect, type Socket } from 'node:net';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, test } from 'vitest';
import { fileNamesOf } from '#lib/server/picture-files.ts';
import { newToken } from '#lib/server/token.ts';
import { request } from '../http.ts';
import { ORIGIN, useParty, type Party } from '../party.ts';
import {
  avif,
  cutOff,
  encode,
  gif,
  heic,
  html,
  huge,
  ofSize,
  photo,
  polyglot,
  SCRIPT,
  secretPhoto,
  SECRETS,
  svg,
  tiff,
  tooLarge,
  upload
} from '../pictures.ts';
import { useFolder } from '../folder.ts';

// Who may do what with the picture of an event, and what the app accepts as one. An assertion that
// fails prints its values. So none of them contains a token.

const MEGABYTE = 1024 * 1024;
const folder = useFolder();
const app = useParty(19, () => ({ DATA_DIR: folder.path, BODY_SIZE_LIMIT: '12M' }));

const NEW = '00000000-0000-4000-8000-000000000000';
type Form = Partial<Parameters<typeof upload>[2]>;
const send = (party: Party, picture?: Buffer | Buffer[], form: Form = {}) =>
  upload(app.port(), party.address, { cookie: party.cookie, origin: ORIGIN, picture, ...form });
const pictureOf = async ({ id }: Party) =>
  (
    await app.query<{ id: string; storage_key: string; alt: string | null; focus: string }>(
      'select id, storage_key, alt, focus from asset where event_id = $1',
      [id]
    )
  )[0];
const withPicture = async (values: Parameters<typeof app.invite>[0] = {}) => {
  const party = await app.invite(values);
  expect((await send(party, await photo())).status).toBe(303);
  const picture = await pictureOf(party);
  if (!picture) throw new Error('The picture was not stored');
  return { party, picture, address: `${party.address}/image/${picture.id}/800` };
};
const remove = (party: Party, id: string, cookie = party.cookie, origin = ORIGIN) =>
  app.post(`${party.address}/host/image?/remove`, { id }, cookie, origin);
const count = async (table: string) => (await app.query(`select 1 from ${table}`)).length;

afterEach(async () => {
  await app.query('delete from event');
  await app.query('delete from file_deletion');
});

const FORM = 'multipart/form-data; boundary=';
/** The first lines of an upload. */
const headOf = (party: Party, length: number, type: string, cookie = party.cookie) =>
  [
    `POST ${party.address}/host/image?/upload HTTP/1.1`,
    ...['Host: party.example', `Origin: ${ORIGIN}`, `Cookie: ${cookie}`, 'Accept: text/html'],
    ...[`Content-Type: ${type}`, `Content-Length: ${length}`, '', '']
  ].join('\r\n');

/** Announces ten megabytes, sends none of them, and returns the first line of the answer. */
const announce = (party: Party, { cookie = party.cookie, type = `${FORM}x` } = {}) =>
  new Promise<string | undefined>((resolve, reject) => {
    const socket = connect(app.port(), '127.0.0.1');
    let text = '';
    socket.on('data', (chunk: Buffer) => {
      text += chunk.toString();
      if (text.includes('\r\n\r\n')) {
        resolve(text.split('\r\n')[0]);
        socket.destroy();
      }
    });
    socket.on('error', reject);
    socket.write(headOf(party, 10 * MEGABYTE, type, cookie));
  });

describe('only the host', () => {
  test('changes or removes the picture', async () => {
    const [own, foreign] = [await withPicture(), await withPicture()];
    const { party } = foreign;
    const { id } = foreign.picture;
    const guest = await app.respond(party.address);
    const strangers = [
      '',
      own.party.cookie,
      `host_token=${newToken()}`,
      'host_token=',
      guest.cookie
    ];
    for (const cookie of strangers) {
      expect((await app.get(`${party.address}/host/image`, cookie)).status).toBe(404);
      expect((await send(party, await photo(), { cookie })).status).toBe(404);
      const fields = { id, alt: 'Other', focus: 'top' };
      expect((await send(party, [], { cookie, fields })).status).toBe(404);
      expect((await remove(party, id, cookie)).status).toBe(404);
    }
    // The right to the own event leads to no picture of another one.
    expect((await send(own.party, [], { fields: { id, alt: 'Other' } })).status).toBe(409);
    expect((await remove(own.party, id)).status).toBe(303);
    expect(await pictureOf(party)).toEqual(foreign.picture);
    expect(await pictureOf(own.party)).toEqual(own.picture);
  });

  test('does so, from the pages of the app', async () => {
    const { party, picture } = await withPicture();
    for (const origin of ['https://other.example', 'null', 'http://party.example']) {
      expect((await send(party, await photo(), { origin })).status).toBe(403);
      expect((await remove(party, picture.id, party.cookie, origin)).status).toBe(403);
    }
    expect(await pictureOf(party)).toEqual(picture);
  });

  test('does so, and never by opening an address', async () => {
    const { party, picture } = await withPicture();
    for (const query of ['', '?/remove', '?/upload', `?/remove&id=${picture.id}`]) {
      for (const method of ['GET', 'HEAD']) {
        const { status } = await request(app.port(), {
          ...{ method, path: `${party.address}/host/image${query}` },
          headers: { cookie: party.cookie }
        });
        expect(status).toBe(200);
      }
    }
    expect(await pictureOf(party)).toEqual(picture);
  });

  test('makes the app read a picture, and only while it can be changed', async () => {
    const party = await app.invite();
    expect(await announce(party, { cookie: `host_token=${newToken()}` })).toBe(
      'HTTP/1.1 404 Not Found'
    );
    await app.set(party, { status: 'cancelled' });
    expect(await announce(party)).toBe('HTTP/1.1 409 Conflict');
    await app.set(party, { status: 'published', startsAt: new Date(Date.now() - 1000) });
    expect(await announce(party)).toBe('HTTP/1.1 409 Conflict');
  });
});

describe('the address of a picture', () => {
  test('shows it in two widths, with fixed headers', async () => {
    const { party, picture } = await withPicture();
    for (const width of [1600, 800]) {
      const path = `${party.address}/image/${picture.id}/${width}`;
      const answer = await app.get(path);
      expect(answer.status).toBe(200);
      expect(answer.headers).toMatchObject({
        ...{ 'content-type': 'image/webp', 'x-content-type-options': 'nosniff' },
        ...{ 'cache-control': 'no-store', 'referrer-policy': 'origin', 'x-robots-tag': 'noindex' },
        'content-length': String(answer.bytes.length)
      });
      expect(answer.headers['set-cookie']).toBeUndefined();
      expect((await sharp(answer.bytes).metadata()).format).toBe('webp');
      const head = await request(app.port(), { method: 'HEAD', path });
      expect([head.status, head.bytes.length]).toEqual([200, 0]);
    }
  });

  test('contains no name of a file, and neither does any page or log', async () => {
    const { party, picture } = await withPicture();
    await app.respond(party.address);
    const pages = [
      ...['', '/host', '/host/image', '/host/edit', '/host/preview', '/host/cancel'],
      ...['/host/guests', '/host/guests/new', '/host/guests/answers', '/host/guests/export'],
      '/host/guests/certain'
    ];
    for (const page of pages) {
      const { status, body } = await app.get(party.address + page, party.cookie);
      // The preview leads back, because this event is no draft.
      expect(status, page).toBe(page === '/host/preview' ? 303 : 200);
      expect(body.includes(picture.storage_key), page).toBe(false);
      expect(body.includes(folder.path), page).toBe(false);
    }
    expect((await app.get(party.address)).body).toContain(`/image/${picture.id}/800`);
    expect(app.output().includes(picture.storage_key)).toBe(false);
    expect(app.output().includes(party.publicId)).toBe(false);
  });

  test('says the same for everything that it does not show', async () => {
    const [{ party, picture }, other] = [await withPicture(), await withPicture()];
    const draft = await withPicture({ status: 'draft' });
    const expired = await withPicture();
    await app.set(expired.party, { deleteAfter: new Date(Date.now() - 1000) });
    const [name = ''] = fileNamesOf(picture.storage_key);
    const base = `${party.address}/image`;
    const paths = [
      ...[`${base}/${picture.id}/801`, `${base}/${picture.id}/0800`, `${base}/${picture.id}/800.0`],
      ...[`${base}/${picture.id}/%38%30%30x`, `${base}/${picture.id}/1600%00`],
      ...[`${base}/${NEW}/800`, `${base}/x/800`, `${base}/${picture.storage_key}/800`],
      ...[`${base}/${name}/800`, `${base}/..%2f..%2f${name}/800`, `${base}/%2e%2e%2f/800`],
      ...[`${base}/${picture.id}/..%2f${name}`, `${base}/${picture.id}%2f..%2f${NEW}/800`],
      // The picture of another event, an unknown event, a draft and an event that is over.
      ...[
        `${base}/${other.picture.id}/800`,
        `/e/${'A'.repeat(party.publicId.length)}/image/${picture.id}/800`
      ],
      ...[`/e/x/image/${picture.id}/800`, draft.address, expired.address]
    ];
    const seen = new Set<string>();
    for (const path of paths) {
      const { status, body, headers } = await app.get(path);
      const { date, ...rest } = headers;
      expect(date).toBeDefined();
      seen.add(JSON.stringify({ status, body, rest }));
    }
    expect([...seen]).toHaveLength(1);
    expect([...seen][0]).toContain('"status":404,"body":"Not Found"');
    // Not even with the token of another host.
    expect((await app.get(draft.address, party.cookie)).status).toBe(404);
    expect((await app.get(draft.address, draft.party.cookie)).status).toBe(200);
  });

  test('never leads out of its folder, whatever the address looks like', async () => {
    const { party, picture } = await withPicture();
    const [name = ''] = fileNamesOf(picture.storage_key);
    for (const path of [
      ...[`${party.address}/image/../../../${name}`, `/${name}`, `/data/${name}`],
      ...[`${party.address}/image/${picture.id}/800/`, `${party.address}/image/${picture.id}`],
      ...[`${party.address}/image/${picture.id}/800/../../../../../../../etc/passwd`]
    ]) {
      const { status, headers } = await app.get(path);
      expect([400, 308, 404]).toContain(status);
      expect(headers['content-type'] ?? '').not.toContain('image');
    }
  });

  test('only takes GET and HEAD', async () => {
    const { party, address } = await withPicture();
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const { status } = await request(app.port(), {
        ...{ method, path: address },
        headers: { cookie: party.cookie, origin: ORIGIN }
      });
      expect(status, method).toBe(405);
    }
    expect((await app.get(address)).status).toBe(200);
  });

  test('ends with its picture', async () => {
    const { party, address } = await withPicture();
    expect((await send(party, await photo())).status).toBe(303);
    expect((await app.get(address, party.cookie)).status).toBe(404);
    const current = await pictureOf(party);
    const next = `${party.address}/image/${current?.id}/800`;
    expect((await app.get(next)).status).toBe(200);
    await remove(party, current?.id ?? '');
    expect((await app.get(next, party.cookie)).status).toBe(404);
  });
});

describe('a file', { timeout: 120_000 }, () => {
  const [FORMAT, READ, HEIC] = [
    'This format does not work',
    'cannot be read',
    'in the HEIC format'
  ];
  test.each([
    ['SVG with a script', svg, FORMAT],
    ['HTML', html, FORMAT],
    ['TIFF', tiff, FORMAT],
    ['GIF', gif, FORMAT],
    ['AVIF', avif, FORMAT],
    ['text', () => Buffer.from('Secret text'), FORMAT],
    ['HEIC', heic, HEIC],
    ['a JPEG that ends early', cutOff, READ],
    ['nothing', () => Buffer.alloc(0), READ],
    ['56 million pixels', huge, 'too many pixels']
  ])('that is no picture for the web is refused with a reason: %s', async (_, create, text) => {
    const party = await app.invite();
    const content = await create();
    for (const [name, type] of [
      ['photo.jpg', 'image/jpeg'],
      ['../../photo.png', 'image/png']
    ] as const) {
      const answer = await send(party, content, { name, type, fields: { alt: 'My cake' } });
      expect(answer.status).toBe(400);
      expect(answer.body).toContain(text);
      // What the host has written stays, what the file contains never comes back.
      expect(answer.body).toContain('value="My cake"');
      expect(answer.body).not.toContain('Secret');
    }
    expect([await count('asset'), await count('file_deletion')]).toEqual([0, 0]);
    expect(app.output()).not.toContain('Secret');
  });

  test('may have ten megabytes, exactly', async () => {
    const party = await app.invite();
    expect((await send(party, await ofSize(10 * MEGABYTE))).status).toBe(303);
    const before = await pictureOf(party);
    for (const picture of [await ofSize(10 * MEGABYTE + 1), await tooLarge()]) {
      const answer = await send(party, picture);
      expect(answer.status).toBe(413);
      expect(answer.body).toContain('It can have at most 10 MB');
    }
    expect(await pictureOf(party)).toEqual(before);
  });

  test('comes alone', async () => {
    const party = await app.invite();
    const both = await send(party, [await photo(), await photo()]);
    expect(both.status).toBe(400);
    expect(both.body).toContain('Choose exactly one picture');
    const none = await send(party);
    expect(none.status).toBe(400);
    expect(none.body).toContain('Choose exactly one picture');
    expect(await count('asset')).toBe(0);
  });

  test('comes in a form with few fields', async () => {
    const party = await app.invite();
    const fields = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`f${i}`, 'x']));
    const answer = await send(party, await photo(), { fields });
    expect(answer.status).toBe(413);
    expect(await count('asset')).toBe(0);
  });

  test('leaves nothing but its pixels, whatever it contained', async () => {
    const [party, other] = [await app.invite(), await app.invite()];
    expect((await send(party, await secretPhoto())).status).toBe(303);
    expect((await send(other, await polyglot())).status).toBe(303);
    for (const one of [party, other]) {
      const picture = await pictureOf(one);
      for (const width of [1600, 800]) {
        const { bytes } = await app.get(`${one.address}/image/${picture?.id}/${width}`);
        const { exif, xmp, iptc, icc } = await sharp(bytes).metadata();
        expect({ exif, xmp, iptc, icc }).toEqual({});
        for (const secret of [...SECRETS, SCRIPT]) expect(bytes.includes(secret)).toBe(false);
      }
    }
  });
});

describe('everything except the file', () => {
  const LIMIT = 64 * 1024;
  const BOUNDARY = '----WebKitFormBoundary0123456789abcdef';
  const post = (party: Party, body: Buffer | string, type: string) =>
    request(app.port(), {
      ...{ method: 'POST', path: `${party.address}/host/image?/upload`, body },
      headers: {
        ...{ origin: ORIGIN, accept: 'text/html', 'accept-language': 'en' },
        ...{ cookie: party.cookie, 'content-type': type }
      }
    });

  test('is as small as in every other form, wherever it stands', async () => {
    const party = await app.invite();
    const picture = await photo();
    const long = 'x'.repeat(9 * MEGABYTE);
    const file = (name: string, headers = '') =>
      `Content-Disposition: form-data; name="picture"; filename="${name}"\r\n${headers}`;
    const forms: Record<string, [string, Buffer | string][]> = {
      'a text': [['Content-Disposition: form-data; name="alt"', long]],
      'a text beside a file': [
        ['Content-Disposition: form-data; name="alt"', 'x'.repeat(LIMIT)],
        [file('a.jpg'), picture]
      ],
      'the name of a field': [[`Content-Disposition: form-data; name="${long}"`, 'x']],
      'the name of a file': [[file(long), picture]],
      'the type of a file': [[file('a.jpg', `Content-Type: ${long}`), picture]],
      'other lines': [[`${'X-A: b\r\n'.repeat(MEGABYTE)}${file('a.jpg')}`, picture]],
      'a file of another field': [
        [file('a.jpg').replace('"picture"', '"other"'), await ofSize(MEGABYTE)]
      ]
    };
    for (const [what, parts] of Object.entries(forms)) {
      const body = Buffer.concat([
        ...parts.flatMap(([head, content]) => [
          Buffer.from(`--${BOUNDARY}\r\n${head.trimEnd()}\r\n\r\n`),
          ...[Buffer.from(content), Buffer.from('\r\n')]
        ]),
        Buffer.from(`--${BOUNDARY}--\r\n`)
      ]);
      const answer = await post(party, body, `multipart/form-data; boundary=${BOUNDARY}`);
      expect(answer.status, what).toBe(413);
      expect(answer.body, what).toContain('That was too much text');
      expect(answer.body.length, what).toBeLessThan(20_000);
    }
    expect(await count('asset')).toBe(0);
  });

  test('belongs to a form whose type names one boundary', async () => {
    const party = await app.invite();
    const body = `--${BOUNDARY}\r\nContent-Disposition: form-data; name="alt"\r\n\r\nx\r\n--${BOUNDARY}--\r\n`;
    for (const [type, isRead] of [
      [FORM + BOUNDARY, true],
      [`${FORM}${'x'.repeat(20)}; boundary=${BOUNDARY}`, false],
      [`${FORM}${'x'.repeat(20)}, ${FORM}${BOUNDARY}`, false],
      ['multipart/form-data', false]
    ] as const) {
      const answer = await post(party, body, type);
      expect(answer.status, type).toBe(400);
      expect(answer.body.includes('Choose exactly one picture'), type).toBe(isRead);
    }
  });

  test('may have 64 KB beside a large picture', async () => {
    const party = await app.invite();
    const alt = 'x'.repeat(LIMIT - 1000);
    const answer = await send(party, await ofSize(9 * MEGABYTE), { fields: { alt } });
    expect(answer.status).toBe(400);
    expect(answer.body).toContain('can have at most 200 characters');
  });

  test('a form of another kind has the usual limit', async () => {
    const party = await app.invite();
    const type = 'application/x-www-form-urlencoded';
    expect((await post(party, `alt=${'x'.repeat(LIMIT - 4)}`, type)).status).toBe(400);
    expect((await post(party, `alt=${'x'.repeat(LIMIT - 3)}`, type)).status).toBe(413);
    // The app does not wait for a larger one either.
    expect(await announce(party, { type })).toBe('HTTP/1.1 413 Payload Too Large');
  });
});

test('an error of the database before an upload shows the usual page', async () => {
  const party = await app.invite();
  await app.query('alter table host_link rename to host_link_away');
  try {
    const answer = await send(party, await photo());
    expect(answer.status).toBe(500);
    expect(answer.body).toContain('<html lang="en-GB">');
    expect(answer.headers).toMatchObject({
      ...{ 'cache-control': 'no-store', 'referrer-policy': 'origin', 'x-robots-tag': 'noindex' },
      'content-security-policy': expect.stringContaining("script-src 'self'") as string
    });
    // Its place is free again, also after many of them.
    await Promise.all(Array.from({ length: 10 }, async () => send(party, await photo())));
  } finally {
    await app.query('alter table host_link_away rename to host_link');
  }
  expect((await send(party, await photo())).status).toBe(303);
});

test('a change that waits too long for others asks to try again, and leaves nothing', async () => {
  const { party, picture } = await withPicture();
  const before = folder.files();
  const other = await app.connect();
  try {
    await other.query('begin');
    await other.query('select 1 from event where id = $1 for update', [party.id]);
    for (const answer of [
      await send(party, await photo()),
      await send(party, [], { fields: { id: picture.id, alt: 'Other' } }),
      await remove(party, picture.id)
    ]) {
      expect(answer.status).toBe(503);
      expect(answer.body).toContain('Nothing was changed. Try again in a moment');
    }
    // Removing works in every state of the event, and so does its message.
    await other.query("update event set status = 'cancelled' where id = $1", [party.id]);
    await other.query('commit');
    await other.query('begin');
    await other.query('select 1 from event where id = $1 for update', [party.id]);
    const answer = await remove(party, picture.id);
    expect(answer.status).toBe(503);
    expect(answer.body).toContain('Nothing was changed. Try again in a moment');
  } finally {
    await other.query('rollback');
    other.release();
  }
  expect(await pictureOf(party)).toEqual(picture);
  await expect.poll(folder.files).toEqual(before);
});

describe('the text about a picture', () => {
  test('is only ever text', async () => {
    const party = await app.invite();
    const alt = `"><img src=x onerror=alert(1)>${SCRIPT}`;
    expect((await send(party, await photo(), { fields: { alt } })).status).toBe(303);
    expect((await pictureOf(party))?.alt).toBe(alt);
    for (const page of ['', '/host/image', '/host/edit']) {
      const { body } = await app.get(party.address + page, party.cookie);
      expect(body).not.toContain(SCRIPT);
      expect(body).not.toContain('<img src=x');
      // The page for changing the event only shows the invitation with JavaScript.
      const isShown = body.includes('&quot;>&lt;img src=x onerror=alert(1)>');
      expect(isShown, page).toBe(page !== '/host/edit');
    }
  });

  test('has 200 characters at most, and the crop is one of three', async () => {
    const { party, picture } = await withPicture();
    const { id } = picture;
    const change = (fields: Record<string, string>) =>
      send(party, [], { fields: { id, ...fields } });
    for (const [fields, text] of [
      [{ alt: 'x'.repeat(201) }, 'can have at most 200 characters'],
      [{ focus: 'left' }, 'Choose top, middle or bottom'],
      [{ focus: '' }, 'Choose top, middle or bottom'],
      [{ focus: 'top; color: red' }, 'Choose top, middle or bottom']
    ] as const) {
      const answer = await change(fields);
      expect(answer.status).toBe(400);
      expect(answer.body).toContain(text);
    }
    expect(await pictureOf(party)).toEqual(picture);
    // Characters as people count them.
    expect((await change({ alt: '👩‍👩‍👧'.repeat(10) + 'ä'.repeat(150) })).status).toBe(303);
    expect((await change({ alt: ' \u200b ' })).status).toBe(303);
    expect((await pictureOf(party))?.alt).toBeNull();
  });
});

describe('many uploads at once', { timeout: 120_000 }, () => {
  /** Begins an upload and never finishes it. */
  const hang = (party: Party): Socket => {
    const socket = connect(app.port(), '127.0.0.1');
    socket.on('error', () => {});
    socket.write(`${headOf(party, MEGABYTE, `${FORM}x`)}--x\r\n`);
    return socket;
  };
  const isOpen = (socket: Socket) => !socket.destroyed;

  test('wait for each other, and whoever leaves makes room', async () => {
    const party = await app.invite();
    const hanging = Array.from({ length: 4 }, () => hang(party));
    // Leaves while it waits, and takes no place later.
    const waiting = hang(party);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const sending = send(party, await photo());
    // Everything else does not wait.
    expect((await app.get(`${party.address}/host/image`, party.cookie)).status).toBe(200);
    waiting.destroy();
    const state = await Promise.race([
      sending.then(() => 'answered'),
      new Promise((resolve) => setTimeout(() => resolve('waiting'), 2_000))
    ]);
    expect(state).toBe('waiting');
    expect(hanging.every(isOpen)).toBe(true);
    for (const socket of hanging) socket.destroy();
    expect((await sending).status).toBe(303);
    // All places are free again.
    const next = await Promise.all(
      Array.from({ length: 10 }, async () => send(party, await photo()))
    );
    expect(next.map(({ status }) => status)).toEqual(Array(10).fill(303));
  });

  test('that wait too long are told to try again', async () => {
    const party = await app.invite();
    const hanging = Array.from({ length: 4 }, () => hang(party));
    await new Promise((resolve) => setTimeout(resolve, 500));
    const start = performance.now();
    const answer = await send(party, await photo());
    expect(performance.now() - start).toBeGreaterThan(14_000);
    expect(answer.status).toBe(503);
    expect(answer.body).toContain('Try again in a moment');
    for (const socket of hanging) socket.destroy();
    expect((await send(party, await photo())).status).toBe(303);
  });

  const processes = () => {
    const lines = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,args='], { encoding: 'utf8' });
    return lines.split('\n').flatMap((line) => {
      const [pid, parent, ...args] = line.trim().split(/\s+/);
      const isOne = parent === String(app.pid()) && args.join(' ').includes('module-typescript');
      return isOne ? [Number(pid)] : [];
    });
  };

  test('process two pictures at the same time, and none for a visitor who has gone', async () => {
    const party = await app.invite();
    const { body, type } = await encode({ picture: await photo(5000, 5000) });
    const boundary = type.split('boundary=')[1] ?? '';
    const sockets = Array.from({ length: 5 }, () => {
      const socket = connect(app.port(), '127.0.0.1');
      socket.on('error', () => {});
      socket.write(headOf(party, body.length, FORM + boundary));
      socket.write(body);
      return socket;
    });
    // None of them ends any more, so a third one would be seen.
    let running: number[] = [];
    const end = performance.now() + 3_000;
    while (running.length < 2 || performance.now() < end) {
      if (performance.now() > end + 30_000) throw new Error('No picture is processed');
      running = processes();
      for (const pid of running) process.kill(pid, 'SIGSTOP');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(running).toHaveLength(2);
    for (const socket of sockets) socket.destroy();
    // Also those that do nothing any more.
    await expect.poll(processes, { timeout: 5_000 }).toEqual([]);
    expect((await send(party, await photo())).status).toBe(303);
  });

  test('end after 15 seconds, with the work that they have started', async () => {
    const party = await app.invite();
    const start = performance.now();
    const sending = send(party, await photo(5000, 5000));
    await expect.poll(processes, { interval: 10, timeout: 30_000 }).toHaveLength(1);
    // From now on, the process takes for ever.
    const [pid = 0] = processes();
    process.kill(pid, 'SIGSTOP');
    const answer = await sending;
    expect(performance.now() - start).toBeGreaterThan(14_000);
    expect(answer.status).toBe(400);
    expect(answer.body).toContain('That took too long');
    expect(processes()).toEqual([]);
    expect([await count('asset'), await count('file_deletion')]).toEqual([0, 0]);
  });
});

describe('an instance with other settings', () => {
  const missing = path.join(folder.path, 'missing');
  const other = useParty(19, () => ({ DATA_DIR: missing }));

  test('starts without its folder, and only pictures do not work', async () => {
    const party = await other.invite();
    const answer = await upload(other.port(), party.address, {
      ...{ cookie: party.cookie, origin: ORIGIN, picture: await photo(300, 200) }
    });
    expect(answer.status).toBe(503);
    expect(answer.body).toContain('Pictures cannot be stored at the moment. Everything else works');
    expect((await other.get('/healthz')).status).toBe(200);
    expect((await other.respond(party.address)).status).toBe(303);
    const lines = other.output().split('\n');
    // Once, at the start.
    expect(lines.filter((line) => line.startsWith('Pictures cannot be stored'))).toEqual([
      'Pictures cannot be stored, see DATA_DIR in docs/betrieb.md (code ENOENT)'
    ]);
    expect(other.output()).not.toContain(missing);
  });

  test('names its own limit for the size', async () => {
    const party = await other.invite();
    const page = await other.get(`${party.address}/host/image`, party.cookie);
    expect(page.body).toContain('at most 448 KB');
    for (const size of [448 * 1024 + 1, 600 * 1024, 11 * MEGABYTE]) {
      const answer = await upload(other.port(), party.address, {
        ...{ cookie: party.cookie, origin: ORIGIN, picture: await ofSize(size) }
      });
      expect(answer.status).toBe(413);
      expect(answer.body).toContain('It can have at most 448 KB');
    }
  });
});
