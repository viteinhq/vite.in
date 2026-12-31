import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import sharp from 'sharp';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  animatedPng,
  animatedWebp,
  chunksOf,
  cmyk,
  CORNERS,
  cutOff,
  demanding,
  huge,
  photo,
  polyglot,
  printed,
  readCorners,
  SCRIPT,
  secretPhoto,
  SECRETS,
  svg,
  tiff,
  tooDeep,
  tooLong,
  transparent,
  transparentPalette,
  turned,
  wideColours,
  withLongTexts,
  withProfile
} from '../../../tests/pictures.ts';
import type { PictureFormat } from './picture-format.ts';
import { freeMemory } from './memory.ts';
import code from './picture-process.ts?raw';
import { PROCESS_ENV } from './own-process.ts';
import { processArguments, processPicture } from './picture-processing.ts';

vi.mock('node:child_process', { spy: true });
vi.mock('./memory.ts', { spy: true });
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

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

  test('may have a profile of up to 4 MB, as for printing', async () => {
    for (const size of [1_000_000, 3_000_000, 4_000_000]) {
      const input = await printed(size);
      const { icc, space } = await sharp(input).metadata();
      expect([icc?.length, space]).toEqual([size, 'cmyk']);
      const [red = 0, green = 255, blue = 255] = await middle((await convert(input))[0]!);
      expect(red).toBeGreaterThan(200);
      expect(Math.max(green, blue)).toBeLessThan(80);
    }
    const png = await withProfile(4_000_000);
    expect((await sharp(png).metadata()).icc).toHaveLength(4_000_000);
    expect(await convert(png, 'png')).toHaveLength(2);
  });

  test('stays transparent', async () => {
    const [picture = Buffer.alloc(0)] = await convert(await transparent(), 'png');
    expect((await middle(picture))[3]).toBe(0);
  });

  // The next three need a part of the file that programs may ignore.
  test('keeps the opacity of a PNG with a list of colours', async () => {
    const palette = await transparentPalette();
    expect(chunksOf(palette)).toEqual(expect.arrayContaining(['PLTE', 'tRNS']));
    const [clear = Buffer.alloc(0)] = await convert(palette, 'png');
    expect((await middle(clear))[3]).toBe(0);
  });

  test('is turned as it was taken, also as PNG', async () => {
    const sideways = await turned(6, 'png');
    expect(chunksOf(sideways)).toContain('eXIf');
    const [upright = Buffer.alloc(0)] = await convert(sideways, 'png');
    expect(await readCorners(upright)).toEqual(Object.keys(CORNERS));
  });

  test('gets the colours of the web, also as PNG', async () => {
    const wide = await wideColours('png');
    expect(chunksOf(wide)).toContain('iCCP');
    const [red = Buffer.alloc(0)] = await convert(wide, 'png');
    const [r = 0, g = 255, b = 255] = await middle(red);
    expect(r).toBeGreaterThan(245);
    expect(Math.max(g, b)).toBeLessThan(30);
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
    ['a side of more than 30,000 pixels', 'png', tooLong, 'pixels'],
    ['more than 200 million bytes', 'png', tooDeep, 'pixels'],
    ['a JPEG with a profile of more than 4 MB', 'jpeg', () => printed(4_000_004), 'unreadable'],
    ['a PNG with a profile of more than 4 MB', 'png', () => withProfile(4_000_004), 'unreadable'],
    ['nothing', 'jpeg', () => Buffer.alloc(0), 'unreadable'],
    // Even if the check of the first bytes let them through.
    ['SVG', 'png', svg, 'unreadable'],
    ['TIFF', 'jpeg', tiff, 'unreadable'],
    ['a JPEG as PNG', 'png', photo, 'unreadable']
  ] as const)('is refused: %s', async (_, format, create, reason) => {
    expect(await processPicture(await create(), format, stays())).toBe(reason);
  });
});

/**
 * Prints the most memory that a process has used, in MiB. On Linux, `maxRSS` begins with the memory
 * of the process that has started it, here the one of the tests. `VmHWM` only counts its own.
 */
const MEASURE = `
const files = await import('node:fs');
const own = () => files.readFileSync('/proc/self/status', 'utf8').match(/VmHWM:\\s+(\\d+)/)[1];
const peak = process.platform === 'linux' ? Number(own()) : process.resourceUsage().maxRSS;
console.error(peak / 1024);`;

describe('the process', { timeout: 60_000 }, () => {
  test.each([
    ['a panorama as PNG', 'png', demanding.png, 560],
    ['a panorama as JPEG', 'jpeg', demanding.jpeg, 560],
    // About as much as without them.
    ['long texts', 'png', withLongTexts, 250]
  ] as const)('needs a limited amount of memory for %s', async (_, format, create, limit) => {
    const input = await create();
    expect(await processPicture(input, format, stays())).toHaveLength(2);
    const { stderr, status } = spawnSync(
      process.execPath,
      processArguments(format, code + MEASURE),
      { env: PROCESS_ENV, input, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }
    );
    expect(status).toBe(0);
    expect(Number(stderr)).toBeGreaterThan(20);
    expect(Number(stderr)).toBeLessThan(limit);
  });

  test('gets none of the settings of the app', async () => {
    // Node would end at once with this setting.
    vi.stubEnv('NODE_OPTIONS', '--import=data:text/javascript,process.exit(3)');
    expect(await processPicture(await photo(), 'jpeg', stays())).toHaveLength(2);
  });

  test('does not start when there is too little memory, which only the log learns', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(freeMemory).mockReturnValueOnce(100 * 1024 * 1024);
    vi.mocked(spawn).mockClear();
    expect(await processPicture(await photo(), 'jpeg', stays())).toBe('failed');
    expect(spawn).not.toHaveBeenCalled();
    expect(log.mock.calls).toEqual([['A picture could not be processed (not enough memory)']]);
  });

  test('may be impossible to start, which only the log learns', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    // What Node does when the system has no more files to open: no streams, and an error later.
    vi.mocked(spawn).mockImplementationOnce(() => {
      const child = new EventEmitter();
      process.nextTick(() => {
        child.emit('error', Object.assign(new Error(), { code: 'EMFILE' }));
        child.emit('close', -24, null);
      });
      return Object.assign(child, { stdin: null, stdout: null, kill: () => false }) as never;
    });
    expect(await processPicture(await photo(), 'jpeg', stays())).toBe('failed');
    // Or streams that never carry anything. Then Node reports the end as well.
    vi.mocked(spawn).mockImplementationOnce(() => {
      const child = new EventEmitter();
      const streams = { stdin: new PassThrough(), stdout: new PassThrough() };
      process.nextTick(() => {
        child.emit('error', Object.assign(new Error(), { code: 'ENOENT' }));
        child.emit('close', -2, null);
      });
      return Object.assign(child, streams, { kill: () => false }) as never;
    });
    expect(await processPicture(await photo(), 'jpeg', stays())).toBe('failed');
    vi.mocked(spawn).mockImplementationOnce(() => {
      throw Object.assign(new Error('Secret text'), { code: 'ENOMEM' });
    });
    expect(await processPicture(await photo(), 'jpeg', stays())).toBe('failed');
    expect(log.mock.calls).toEqual([
      ['A picture could not be processed (code EMFILE)'],
      ['A picture could not be processed (code ENOENT)'],
      ['A picture could not be processed (code ENOMEM)']
    ]);
  });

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
