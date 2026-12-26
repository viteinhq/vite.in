import sharp from 'sharp';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { eventDateParts, formatEventDate, formatEventDay } from '#lib/event-time.ts';
import { THEMES, VARIANTS } from '#lib/ui/themes.ts';
import { PREVIEW_HEIGHT, PREVIEW_WIDTH, drawPreview, type Drawing } from './preview-drawing.ts';
import { processPreview } from './preview-processing.ts';

vi.mock('node:child_process', { spy: true });
afterEach(() => {
  vi.restoreAllMocks();
});

/** For tests that start a process, which takes longer on a busy machine. */
const PROCESS = { timeout: 30_000 };

const START = new Date('2027-06-12T16:00:00Z');
const DATE = {
  date: formatEventDate(START, 'Europe/Zurich', 'de-CH'),
  parts: eventDateParts(START, 'Europe/Zurich', 'de-CH'),
  day: formatEventDay(START, 'Europe/Zurich', 'de-CH')
};
const TITLES = {
  short: 'Fest',
  long: 'Grosses Sommerfest zum Geburtstag von Alexandra und zur Einweihung des neuen Gartenhauses am schönen See bei Rapperswil!'
};
const stays = () => new AbortController().signal;
/** Pure noise, which no format can make small. */
const noise = (width = 1600, height = 1200) =>
  sharp({
    create: {
      ...{ width, height, channels: 3, background: 'gray' },
      noise: { type: 'gaussian', mean: 128, sigma: 90 }
    }
  })
    .webp({ quality: 90 })
    .toBuffer();
const make = async (drawing: Drawing | undefined, photo?: Buffer) => {
  if (!drawing) throw new Error('Nothing is drawn');
  const result = await processPreview(drawing, photo, stays());
  if (!Buffer.isBuffer(result)) throw new Error(result.problem);
  return result;
};

test('the long title has 120 characters', () => {
  expect(TITLES.long).toHaveLength(120);
});

describe.each(THEMES.flatMap((theme) => VARIANTS.map((variant) => ({ theme, variant }))))(
  '$theme $variant',
  PROCESS,
  (design) => {
    test.each([
      ['short', false],
      ['short', true],
      ['long', false],
      ['long', true]
    ] as const)('with a %s title, photo: %s, has the right size', async (title, hasPhoto) => {
      const text = { title: TITLES[title], ...DATE };
      const drawing = drawPreview(design, text, hasPhoto ? 'center' : undefined);
      const made = await make(drawing, hasPhoto ? await noise() : undefined);
      const { format, width, height, isProgressive, exif } = await sharp(made).metadata();
      expect({ format, width, height }).toEqual({
        ...{ format: 'jpeg', width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT }
      });
      expect([isProgressive, exif]).toEqual([true, undefined]);
      expect(made.length).toBeLessThanOrEqual(300_000);
    });
  }
);

test('the photo is in the picture, with the part that the host has chosen', async () => {
  // Red above, blue below.
  const half = { width: 800, height: 1000, channels: 3 } as const;
  const photo = await sharp({ create: { ...half, height: 2000, background: 'red' } })
    .composite([{ input: { create: { ...half, background: 'blue' } }, left: 0, top: 1000 }])
    .webp()
    .toBuffer();
  for (const theme of THEMES) {
    for (const [focus, channel] of [
      ['top', 0],
      ['bottom', 2]
    ] as const) {
      const drawing = drawPreview({ theme, variant: 1 }, { title: 'Fest', ...DATE }, focus);
      const { data } = await sharp(await make(drawing, photo))
        .extract({ left: theme === 'briefkarte' ? 250 : 900, top: 300, width: 1, height: 1 })
        .raw()
        .toBuffer({ resolveWithObject: true });
      expect([...data].map((value) => value > 200)).toEqual(
        [0, 1, 2].map((index) => index === channel)
      );
    }
  }
  // It starts six processes, one after the other.
}, 60_000);

describe('says why there is no picture', () => {
  const drawing = { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>' };

  test('when it takes too long', async () => {
    expect(await processPreview(drawing, undefined, stays(), 1)).toEqual({ problem: 'slow' });
  });

  test('when the app stops', async () => {
    const stopped = AbortSignal.abort();
    expect(await processPreview(drawing, undefined, stopped)).toEqual({ problem: 'gone' });
  });

  test('when a drawing or a photo cannot be read', PROCESS, async () => {
    const wrong = { problem: 'exit code 1' };
    expect(await processPreview({ svg: 'x' }, undefined, stays())).toEqual(wrong);
    const place = { width: 9, height: 9, focus: 'top' as const };
    // The app itself stores photos only as WebP.
    const png = await sharp(await noise(9, 9))
      .png()
      .toBuffer();
    expect(await processPreview({ ...drawing, photo: place }, png, stays())).toEqual(wrong);
  });
});
