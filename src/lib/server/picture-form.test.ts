import { isHttpError } from '@sveltejs/kit';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { encode, photo } from '../../../tests/pictures.ts';
import { MAX_FIELDS } from './body-limits.ts';
import { readPictureForm } from './picture-form.ts';

const LIMIT = 64 * 1024;
const MULTIPART = 'multipart/form-data; boundary=';
const B = '----WebKitFormBoundary0123456789abcdef';
const OTHER = '----another0123456789abcdef';
const ALT = 'Content-Disposition: form-data; name="alt"';
const FILE = 'Content-Disposition: form-data; name="picture"; filename="a.jpg"';

const form = (parts: [head: string, content: string][], boundary = B) =>
  Buffer.from(
    [
      ...parts.map(([head, content]) => `--${boundary}\r\n${head}\r\n\r\n${content}\r\n`),
      `--${boundary}--\r\n`
    ].join('')
  );
const parser = vi.spyOn(Response.prototype, 'formData');
afterEach(() => parser.mockClear());

/** The status of the answer, or the fields. Says also whether anything has parsed the form. */
const read = async (body: Buffer<ArrayBuffer>, type: string) => {
  const status = await readPictureForm(body, type).then(
    (fields) => [...fields.keys()].join(' '),
    (error: unknown) => (isHttpError(error) ? error.status : error)
  );
  return [status, parser.mock.calls.length > 0 ? 'parsed' : 'not parsed'];
};

describe('the form with a picture', () => {
  test.each([
    ['Chromium and Safari', B, B],
    ['Firefox', '----geckoformboundary1d2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b', undefined],
    ['older versions of Firefox', '-----------------------------41184676334', undefined],
    ['Node', '----formdata-undici-012345678901', undefined],
    ['the longest one', 'x'.repeat(70), undefined],
    ['the shortest one', 'x'.repeat(16), undefined],
    ['the shortest one in quotes', 'x'.repeat(16), `"${'x'.repeat(16)}"`],
    ['all characters that need quotes', "aa'()+_,-./:=? b", `"aa'()+_,-./:=? b"`]
  ])('is read with the boundary of %s', async (_, boundary, written = boundary) => {
    const body = form(
      [
        [ALT, 'Lena'],
        [FILE, 'x']
      ],
      boundary
    );
    expect(await read(body, MULTIPART + written)).toEqual(['alt picture', 'parsed']);
    parser.mockClear();
    const other = `Multipart/Form-Data;Boundary=${written}`;
    expect(await read(body, other)).toEqual(['alt picture', 'parsed']);
  });

  test('keeps every byte of the file', async () => {
    const picture = await photo();
    const { body, type } = await encode({ picture });
    const file = (await readPictureForm(Buffer.from(body), type)).get('picture') as File;
    expect(Buffer.from(await file.arrayBuffer()).equals(picture)).toBe(true);
  });

  test.each([
    'multipart/form-data',
    MULTIPART,
    `${MULTIPART}""`,
    MULTIPART + 'x'.repeat(15),
    `${MULTIPART}"${'x'.repeat(15)}"`,
    MULTIPART + 'x'.repeat(71),
    `${MULTIPART}"${B} "`,
    `${MULTIPART}${B}ä`,
    `${MULTIPART}${B}:b`,
    `${MULTIPART}"a\\"${B}"`,
    `${MULTIPART}"${B}`,
    `multipart/form-data; xboundary=${OTHER}; boundary=${B}`,
    `${MULTIPART}${OTHER}; boundary=${B}`,
    `${MULTIPART}${OTHER}, ${MULTIPART}${B}`,
    `${MULTIPART}${B}; boundary=${OTHER}`,
    `${MULTIPART}${B}; charset=utf-8`
  ])('is not parsed unless its type names one boundary only: %s', async (type) => {
    expect(await read(form([[ALT, 'Lena']]), type)).toEqual([400, 'not parsed']);
  });

  const long = 'x'.repeat(LIMIT);
  test.each<[string, [string, string][]]>([
    ['the name of a field', [[`Content-Disposition: form-data; name="${long}"`, 'x']]],
    ['the name of a file', [[FILE.replace('a.jpg', long), 'x']]],
    ['the type of a file', [[`${FILE}\r\nContent-Type: ${long}`, 'x']]],
    ['other lines', [[`${'a:b\r\n'.repeat(LIMIT / 5)}${ALT}`, 'x']]],
    ['other attributes', [[ALT + ';a=b'.repeat(LIMIT / 4), 'x']]],
    [
      'all of them together',
      Array.from({ length: 9 }, () => [ALT + ';a=b'.repeat(LIMIT / 32), 'x'])
    ]
  ])('is not parsed when much stands around its values: %s', async (_, parts) => {
    const type = MULTIPART + B;
    expect(await read(form(parts), type)).toEqual([413, 'not parsed']);
    // Whatever stands before the first part.
    const longer = Buffer.concat([Buffer.from('--other\r\n\r\n\r\n'), form(parts)]);
    expect(await read(longer, type)).toEqual([413, 'not parsed']);
  });

  test('is not parsed when it has many parts, also without the name of a field', async () => {
    const parts = (count: number) => form(Array.from({ length: count }, () => ['a: b', long]));
    // Within the number of fields, each of them has a value that does not count here.
    expect((await read(parts(MAX_FIELDS), MULTIPART + B))[1]).toBe('parsed');
    parser.mockClear();
    expect(await read(parts(MAX_FIELDS + 2), MULTIPART + B)).toEqual([413, 'not parsed']);
  });

  test('has 64 KB for everything but the picture', async () => {
    const type = MULTIPART + B;
    const big = 'x'.repeat(2 * LIMIT);
    expect((await read(form([[FILE, big]]), type))[0]).toBe('picture');
    expect((await read(form([[ALT, big]]), type))[0]).toBe(413);
    expect((await read(form([[FILE.replace('picture', 'other'), big]]), type))[0]).toBe(413);
  });
});
