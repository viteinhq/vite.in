import { describe, expect, test } from 'vitest';
import { highlightProblem, initialOf, isFlat, MAX_HIGHLIGHT_LENGTH, roomFor } from './highlight.ts';

const FAMILY = '👨‍👩‍👧‍👦';
const LONGEST_EMOJI = '👩🏽‍❤️‍💋‍👨🏿';

describe('a highlight', () => {
  test.each([
    '',
    '40',
    'JA!',
    'WWWWWW',
    '🎉🎉🎉🎉🎉🎉',
    FAMILY.repeat(6),
    LONGEST_EMOJI.repeat(6),
    '🏴󠁧󠁢󠁥󠁮󠁧󠁿'.repeat(6),
    'u\u0308'.repeat(6),
    '<b>40<'
  ])('may be %j', (text) => {
    expect(highlightProblem(text)).toBeUndefined();
  });

  test.each(['1234567', '🎉'.repeat(7), `${FAMILY.repeat(6)}!`, 'JA JA J'])(
    'with more than six visible characters, such as %j, is too long',
    (text) => {
      expect(highlightProblem(text)).toBe('long');
    }
  );

  test('with few visible characters still has a limit', () => {
    const marks = (length: number) => `a${'\u0301'.repeat(length - 1)}`;
    expect(highlightProblem(marks(MAX_HIGHLIGHT_LENGTH))).toBeUndefined();
    expect(highlightProblem(marks(MAX_HIGHLIGHT_LENGTH + 1))).toBe('complex');
    expect(highlightProblem(marks(100_000))).toBe('complex');
  });
});

describe('the first letter of the host', () => {
  test.each([
    ['Lena Muster', 'L'],
    ['élodie', 'É'],
    ['e\u0301lodie', 'E\u0301'],
    ['\u200b\u2060 anna', 'A'],
    ['🎉 Team', '🎉'],
    [`${FAMILY} Keller`, FAMILY],
    ['Ида', 'И'],
    ['\u200b', '']
  ])('of %j is %j', (name, letter) => {
    expect(initialOf(name, 'de-CH')).toBe(letter);
  });
});

describe('the room a figure needs', () => {
  const tenths = (text: string) => roomFor(text).tenths;

  test('grows with its characters, by how wide they are', () => {
    expect(tenths('1')).toBeLessThan(tenths('44'));
    expect(tenths('iiii')).toBeLessThan(tenths('WWWW'));
    expect(tenths('40')).toBeLessThan(tenths('400'));
    expect(tenths('e\u0301')).toBe(tenths('e'));
    expect(roomFor('')).toEqual({ tenths: 0, wide: 0 });
  });

  test('counts characters from other fonts, however many parts they have', () => {
    expect(roomFor(LONGEST_EMOJI.repeat(6))).toEqual({ tenths: 0, wide: 6 });
    expect(roomFor(`4${FAMILY}`)).toEqual({ tenths: 5, wide: 1 });
    expect(roomFor('祝ж')).toEqual({ tenths: 0, wide: 2 });
  });

  test('always has a step in the style sheet', () => {
    const all = Array.from({ length: 0x3000 }, (_, code) => String.fromCharCode(code + 32));
    expect(Math.max(...all.map((character) => tenths(character.repeat(6))))).toBeLessThan(50);
  });

  test('is lower for digits and capital letters without marks', () => {
    for (const text of ['40', 'JA!', '14']) expect(isFlat(text)).toBe(true);
    for (const text of ['ja', 'ÄH', '🎉', 'Q', '1,5', '']) expect(isFlat(text)).toBe(false);
  });
});
