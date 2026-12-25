import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { describe, expect, test } from 'vitest';
import {
  animatedPng,
  animatedWebp,
  cmyk,
  CORNERS,
  cutOff,
  huge,
  photo,
  polyglot,
  readCorners,
  SCRIPT,
  secretPhoto,
  SECRETS,
  svg,
  tiff,
  transparent,
  turned,
  wideColours
} from '../../../tests/pictures.ts';
import type { PictureFormat } from './picture-format.ts';
import { processPicture } from './picture-processing.ts';

const stays = () => new AbortController().signal;
const convert = async (input: Buffer, format: PictureFormat = 'jpeg') => {
  const result = await processPicture(input, format, stays());
  if (typeof result === 'string') throw new Error(result);
  return result;
};
/** The colour in the middle, as red, green, blue and, if there is one, opacity. */
const middle = async (picture: Buffer) => {
  const { data, info } = await sharp(picture).raw().toBuffer({ resolveWithObject: true });
  const at =
    (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels;
  return [...data.subarray(at, at + info.channels)];
};
const sizes = async (pictures: Buffer[]) =>
  (await Promise.all(pictures.map((it) => sharp(it).metadata()))).map(({ width, height }) => [
    ...[width, height]
  ]);
/** The processes that this one has started and that still run. */
const children = () => {
  const list = execFileSync('ps', ['-A', '-o', 'ppid=,args='], { encoding: 'utf8' });
  return list.split('\n').filter((line) => {
    const [parent, ...args] = line.trim().split(/\s+/);
    return Number(parent) === process.pid && args.join(' ').includes('module-typescript');
  });
};

describe('a picture', { timeout: 60_000 }, () => {
  test('gets two sizes in WebP', async () => {
    const result = await convert(await photo(3000, 2000));
    expect(await sizes(result)).toEqual([
      [1600, 1067],
      [800, 534]
    ]);
    for (const picture of result) expect((await sharp(picture).metadata()).format).toBe('webp');
  });

  test('is never enlarged', async () => {
    expect(await sizes(await convert(await photo(1000, 500)))).toEqual([
      [1000, 500],
      [800, 400]
    ]);
    expect(await sizes(await convert(await photo(90, 60)))).toEqual([
      [90, 60],
      [90, 60]
    ]);
  });

  test('may be very high, WebP has a limit for that', async () => {
    const png = await sharp({
      create: { width: 1600, height: 20_000, channels: 3, background: '#fff' }
    })
      .png()
      .toBuffer();
    expect(await sizes(await convert(png, 'png'))).toEqual([
      [512, 6400],
      [256, 3200]
    ]);
  });

  test('keeps nothing but its pixels', async () => {
    const input = await secretPhoto();
    // Proves that the photo contains what must go.
    const before = await sharp(input).metadata();
    expect(before.exif?.includes('Secret camera')).toBe(true);
    for (const name of ['exif', 'xmp', 'iptc', 'icc'] as const) expect(before[name]).toBeDefined();
    for (const secret of SECRETS) expect(input.includes(secret), secret).toBe(true);
    for (const picture of await convert(input)) {
      const { exif, xmp, iptc, icc, orientation, comments, density } =
        await sharp(picture).metadata();
      expect({ exif, xmp, iptc, icc, orientation, comments }).toEqual({});
      expect([undefined, 72]).toContain(density);
      for (const secret of [...SECRETS, 'Exif', 'EXIF', 'ICCP', 'XMP']) {
        expect(picture.includes(secret), secret).toBe(false);
      }
    }
  });

  // What the corners of the stored pixels are, by the definition of these numbers in EXIF.
  test.each([
    [1, 'red green blue white'],
    [2, 'green red white blue'],
    [3, 'white blue green red'],
    [4, 'blue white red green'],
    [5, 'red blue green white'],
    [6, 'green white red blue'],
    [7, 'white green blue red'],
    [8, 'blue red white green']
  ])('is turned as it was taken: %i', async (orientation, stored) => {
    const input = await turned(orientation);
    expect((await readCorners(input)).join(' ')).toBe(stored);
    const [picture = Buffer.alloc(0)] = await convert(input);
    expect(await readCorners(picture)).toEqual(Object.keys(CORNERS));
    expect(await sizes([picture])).toEqual([[60, 40]]);
  });

  test('gets the colours of the web', async () => {
    // The brightest red of a wide profile becomes the brightest red of the web.
    const [r = 0, g = 255, b = 255] = await middle((await convert(await wideColours()))[0]!);
    expect(r).toBeGreaterThan(245);
    expect(Math.max(g, b)).toBeLessThan(30);
    const [printed = Buffer.alloc(0)] = await convert(await cmyk());
    const [red = 0, green = 255, blue = 255] = await middle(printed);
    expect((await sharp(printed).metadata()).space).toBe('srgb');
    expect(red).toBeGreaterThan(200);
    expect(Math.max(green, blue)).toBeLessThan(80);
  });

  test('stays transparent', async () => {
    const [picture = Buffer.alloc(0)] = await convert(await transparent(), 'png');
    expect((await middle(picture))[3]).toBe(0);
  });

  test.each([
    ['WebP', 'webp', animatedWebp],
    ['PNG', 'png', animatedPng]
  ] as const)('stands still when it was an animation: %s', async (_, format, create) => {
    for (const picture of await convert(await create(), format)) {
      const { pages, width, height } = await sharp(picture).metadata();
      expect({ pages: pages ?? 1, width, height }).toEqual({ pages: 1, width: 300, height: 200 });
      const [r = 0, , b = 255] = await middle(picture);
      expect(r).toBeGreaterThan(200);
      expect(b).toBeLessThan(50);
    }
  });

  test('loses what stands behind it', async () => {
    for (const picture of await convert(await polyglot())) {
      expect(picture.includes(SCRIPT)).toBe(false);
      expect(picture.includes('doctype')).toBe(false);
    }
  });
});

describe('what is no picture of its format', { timeout: 60_000 }, () => {
  const half = async (picture: Promise<Buffer>) => (await picture).subarray(0, 400);
  test.each([
    ['a JPEG that ends early', 'jpeg', cutOff, 'unreadable'],
    [
      'a PNG that ends early',
      'png',
      () =>
        half(
          sharp(Buffer.alloc(30_000, 'ab'), { raw: { width: 100, height: 100, channels: 3 } })
            .png({ compressionLevel: 0 })
            .toBuffer()
        ),
      'unreadable'
    ],
    [
      'a WebP that ends early',
      'webp',
      () => half(photo(400, 400).then((it) => sharp(it).webp().toBuffer())),
      'unreadable'
    ],
    ['more than 50 million pixels', 'png', huge, 'pixels'],
    ['nothing', 'jpeg', () => Buffer.alloc(0), 'unreadable'],
    // Even if the check of the first bytes let them through.
    ['SVG', 'png', svg, 'unreadable'],
    ['TIFF', 'jpeg', tiff, 'unreadable'],
    ['a JPEG as PNG', 'png', photo, 'unreadable']
  ] as const)('is refused: %s', async (_, format, create, reason) => {
    expect(await processPicture(await create(), format, stays())).toBe(reason);
  });
});

describe('the process', { timeout: 60_000 }, () => {
  test('ends when the time is over', async () => {
    expect(await processPicture(await photo(), 'jpeg', stays(), 1)).toBe('slow');
    expect(children()).toEqual([]);
  });

  test('ends when the visitor has gone', async () => {
    const visit = new AbortController();
    const result = processPicture(await photo(4000, 3000), 'jpeg', visit.signal);
    expect(children()).toHaveLength(1);
    visit.abort();
    expect(await result).toBe('gone');
    expect(children()).toEqual([]);
    expect(await processPicture(await photo(), 'jpeg', visit.signal)).toBe('gone');
  });
});
