import { readdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { expect, test } from 'vitest';
import { THEMES, VARIANTS } from '#lib/ui/themes.ts';
import { drawReady, PREVIEW_HEIGHT, PREVIEW_WIDTH } from './preview-drawing.ts';
import { MAX_PREVIEW, processPreview } from './preview-processing.ts';
import { readyPreview } from './ready-previews.ts';

// After a change of a template, this command makes the pictures again:
// UPDATE_PREVIEWS=1 pnpm vitest run src/lib/server/ready-previews.test.ts

const folder = path.join(import.meta.dirname, 'ready-previews');
const designs = THEMES.flatMap((theme) => VARIANTS.map((variant) => ({ theme, variant })));
const pixels = (picture: Buffer) => sharp(picture).raw().toBuffer({ resolveWithObject: true });

test.each(designs)('the picture without text of $theme $variant is up to date', async (design) => {
  const file = path.join(folder, `${design.theme}-${design.variant}.jpg`);
  const drawing = { svg: drawReady(design) };
  const made = await processPreview(drawing, undefined, new AbortController().signal);
  if (!Buffer.isBuffer(made)) throw new Error(made.problem);
  if (process.env.UPDATE_PREVIEWS) writeFileSync(file, made);

  const stored = await readFile(file);
  expect(stored.length).toBeLessThan(MAX_PREVIEW);
  const [is, should] = await Promise.all([pixels(stored), pixels(made)]);
  expect([is.info.width, is.info.height]).toEqual([PREVIEW_WIDTH, PREVIEW_HEIGHT]);
  // Another system may round differently, but nobody would see that.
  let largest = 0;
  is.data.forEach((value, at) => {
    largest = Math.max(largest, Math.abs(value - (should.data[at] ?? 0)));
  });
  expect(largest).toBeLessThan(48);
});

test('every template has one, and there are no others', () => {
  expect(readdirSync(folder).sort()).toEqual(
    designs.map(({ theme, variant }) => `${theme}-${variant}.jpg`).sort()
  );
  const addresses = designs.map((design) => readyPreview(design));
  expect(new Set(addresses).size).toBe(designs.length);
});
