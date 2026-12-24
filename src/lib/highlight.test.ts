import { describe, expect, test } from 'vitest';
import {
  cleanHighlight,
  highlightProblem,
  initialOf,
  isFlat,
  MAX_HIGHLIGHT_LENGTH,
  roomFor
} from './highlight.ts';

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
    ['\u200b', ''],
    ['«Lena»', 'L'],
    ['„Lena“', 'L'],
    ['(lena)', 'L'],
    ['- 3 Freunde', '3'],
    ['«🎉» Team', '🎉'],
    ['"🇨🇭"', '🇨🇭'],
    ['4️⃣ Freunde', '4️⃣'],
    ['?!', '?'],
    ['ßtefan', 'ß'],
    ['ﬁn', 'ﬁ']
  ])('of %j is %j', (name, letter) => {
    expect(initialOf(name, 'de-CH')).toBe(letter);
  });
});

describe('characters that nobody sees', () => {
  test.each([
    ['40\u200b\u200b\u200b\u200b\u200b', '40'],
    ['\u2060\ufeff4\u00ad0\u202e', '40'],
    ['\u200d40\u200d', '40\u200d'],
    ['\u200b \u200bJA!\u3164', 'JA!'],
    ['J\u200bA', 'JA'],
    ['A \u200b B', 'A B'],
    ['\ufe0f', '']
  ])('do not stay in %j', (text, expected) => {
    expect(cleanHighlight(text)).toBe(expected);
    expect(cleanHighlight(expected)).toBe(expected);
  });

  test.each([
    FAMILY,
    LONGEST_EMOJI,
    '🏴󠁧󠁢󠁥󠁮󠁧󠁿',
    '4️⃣0️⃣',
    '❤️',
    '🇨🇭',
    'e\u0301',
    // Persian and Hindi need joiners inside of words, some Chinese names a variant of a character.
    'می\u200cخ',
    'क्\u200dष',
    '葛\u{e0100}'
  ])('stay where the character %j needs them', (text) => {
    expect(cleanHighlight(text)).toBe(text);
  });

  test('do not make a text shorter that is too long for its parts', () => {
    expect(highlightProblem(cleanHighlight(`40${'\ufe0f'.repeat(300)}`))).toBe('complex');
  });
});

describe('the room a figure needs', () => {
  const tenths = (text: string) => roomFor(text).tenths;
  const fitted = (text: string) =>
    roomFor(text).parts.flatMap((part) => (part.length === undefined ? [] : [part.text]));

  test('grows with its characters, by how wide they are', () => {
    expect(tenths('1')).toBeLessThan(tenths('44'));
    expect(tenths('iiii')).toBeLessThan(tenths('WWWW'));
    expect(tenths('40')).toBeLessThan(tenths('400'));
    expect(tenths('OOOOOO')).toBeLessThan(tenths('ŒŒŒŒŒŒ'));
    expect(tenths('e\u0301')).toBe(tenths('é'));
    expect(roomFor('')).toEqual({ tenths: 0, wide: 0, fitted: 0, parts: [] });
  });

  test('counts emojis and letters of other fonts, however many parts they have', () => {
    expect(roomFor(LONGEST_EMOJI.repeat(6))).toMatchObject({ tenths: 0, wide: 6, fitted: 0 });
    expect(roomFor(`4${FAMILY}`)).toMatchObject({ tenths: 5, wide: 1, fitted: 0 });
    expect(roomFor('祝ж')).toMatchObject({ tenths: 0, wide: 2, fitted: 0 });
    expect(roomFor('4️⃣0️⃣')).toMatchObject({ tenths: 0, wide: 2, fitted: 0 });
    expect(roomFor('🇨🇭❤️')).toMatchObject({ tenths: 0, wide: 2, fitted: 0 });
  });

  test('is fixed for everything whose width nobody knows', () => {
    for (const text of [
      '﷽',
      '௵௵',
      '\u{1242b}',
      'नमः',
      'سلام',
      '⸻',
      'Ǆ',
      `A${'\u0301'.repeat(80)}`
    ]) {
      expect(fitted(text), text).toEqual([text]);
      expect(roomFor(text).fitted, text).toBeGreaterThan(0);
    }
    // One of them does not change the others. Neighbours stay together, some scripts connect them.
    expect(roomFor('JA﷽௵!').parts.map(({ text }) => text)).toEqual(['JA', '﷽௵', '!']);
    expect(fitted('40 JA')).toEqual([]);
  });

  test('always has a step in the style sheet', () => {
    const all = Array.from({ length: 0x3000 }, (_, code) => String.fromCharCode(code + 32));
    for (const character of all) {
      const room = roomFor(character.repeat(6));
      if (room.tenths >= 50 || room.wide > 6 || room.fitted > 6) expect(character).toBe('');
    }
    expect(all).toHaveLength(0x3000);
  });

  test('is lower for digits and capital letters without marks', () => {
    for (const text of ['40', 'JA!', '14']) expect(isFlat(text)).toBe(true);
    for (const text of ['ja', 'ÄH', '🎉', 'Q', '1,5', '']) expect(isFlat(text)).toBe(false);
  });
});
