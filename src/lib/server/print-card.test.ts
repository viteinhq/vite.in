import jsQR from 'jsqr';
import { expect, test } from 'vitest';
import { qrCode, SIZES, sizeFor } from './print-card.ts';

/** Draws the path the way a printer would, with a free space of four modules around it. */
function draw({ size, path }: ReturnType<typeof qrCode>, scale = 4) {
  const side = (size + 8) * scale;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  const shapes = [...path.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)];
  expect(shapes.map(([shape]) => shape).join('')).toBe(path);
  for (const shape of shapes) {
    const [x = 0, y = 0, width = 0] = shape.slice(1).map(Number);
    for (let row = (y + 4) * scale; row < (y + 5) * scale; row++) {
      const from = (row * side + (x + 4) * scale) * 4;
      for (let at = from; at < from + width * scale * 4; at++) if (at % 4 < 3) pixels[at] = 0;
    }
  }
  return jsQR(pixels, side, side)?.data;
}

test.each([
  'https://a.example/e/x',
  'http://localhost:4173/e/V1StGXR8_Z5jdHi6B-myT',
  `https://${'long-name.'.repeat(20)}example/e/V1StGXR8_Z5jdHi6B-myT`
])('the code of %s leads exactly there', (address) => {
  expect(draw(qrCode(address))).toBe(address);
});

test('the code stays readable when a seventh of it is lost', () => {
  const { path } = qrCode('https://party.example/e/V1StGXR8_Z5jdHi6B-myT');
  const isDark = (x: number, y: number) =>
    [...path.matchAll(/M(\d+) (\d+)h(\d+)/g)].some(([, from, row, width]) => {
      const start = Number(from);
      return Number(row) === y && x >= start && x < start + Number(width);
    });
  // Every code names its level of error correction in these two modules: level M is `10`.
  expect([isDark(0, 8), isDark(1, 8)]).toEqual([true, false]);
});

test('letters of other scripts count as wide', () => {
  const blocks = (letter: string) => [letter.repeat(400)];
  expect(sizeFor('Fest', blocks('\u1200'))).toBe(sizeFor('Fest', blocks('W')));
  expect(sizeFor('Fest', blocks('д'))).toBe(sizeFor('Fest', blocks('d')));
});

test('the more there is on the card, the smaller is the text', () => {
  const few = sizeFor('Fest', ['Samstag', 'Kim']);
  const more = sizeFor('Grosses Fest im Garten', ['Samstag\n18:00', 'x'.repeat(200), 'Kim']);
  const most = sizeFor('W'.repeat(120), ['Samstag\n18:00', 'W'.repeat(80), 'W'.repeat(500)]);
  expect(few).toBe(0);
  expect(more).toBeGreaterThan(few);
  expect(most).toBeGreaterThan(more);
  expect(most).toBeLessThan(SIZES.length);
});
