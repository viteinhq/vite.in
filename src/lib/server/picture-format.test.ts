import { expect, test } from 'vitest';
import {
  animatedPng,
  animatedWebp,
  avif,
  gif,
  heic,
  html,
  photo,
  polyglot,
  svg,
  tiff,
  transparent
} from '../../../tests/pictures.ts';
import { detectFormat } from './picture-format.ts';

test.each([
  ['a photo', photo, 'jpeg'],
  ['a photo with a page behind it', polyglot, 'jpeg'],
  ['a PNG', transparent, 'png'],
  ['an animated PNG', animatedPng, 'png'],
  ['an animated WebP', animatedWebp, 'webp'],
  ['HEIC', heic, 'heic'],
  ['SVG', svg, undefined],
  ['HTML', html, undefined],
  ['TIFF', tiff, undefined],
  ['GIF', gif, undefined],
  ['AVIF', avif, undefined]
])('recognises %s by its content', async (_, create, format) => {
  expect(detectFormat(await create())).toBe(format);
});

test.each([
  ['', undefined],
  ['\xff\xd8', undefined],
  ['RIFF\0\0\0\0WAVE', undefined],
  ['\0\0\0\x18ftypmif1\0\0\0\0mif1heix', 'heic'],
  ['\0\0\0\x18ftypmif1\0\0\0\0mif1avif', undefined],
  ['\0\0\0\x18ftypisom\0\0\0\0isomheic', undefined]
])('reads no more than there is: %j', (text, format) => {
  expect(detectFormat(Buffer.from(text, 'latin1'))).toBe(format);
});
