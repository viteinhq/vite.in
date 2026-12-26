import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  cleanHighlight,
  highlightProblem,
  initialOf,
  isFlat,
  MAX_HIGHLIGHT_LENGTH,
  roomFor,
  shownHighlight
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
    ['\ufe0f', ''],
    [`x${' '.repeat(250)}\u2800`, 'x'],
    [`${' '.repeat(250)}4${' '.repeat(250)}0\u2800`, '4 0'],
    ['A \u0301B', 'A B'],
    [`40${'\u200b'.repeat(250)}`, '40']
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

  test('grows with its characters, by how wide they are', () => {
    expect(tenths('1')).toBeLessThan(tenths('44'));
    expect(tenths('iiii')).toBeLessThan(tenths('WWWW'));
    expect(tenths('40')).toBeLessThan(tenths('400'));
    expect(tenths('OOOOOO')).toBeLessThan(tenths('ŒŒŒŒŒŒ'));
    expect(tenths('e\u0301')).toBe(tenths('é'));
    expect(roomFor('')).toEqual({ tenths: 0, wide: 0, isDrawn: false });
  });

  test('counts emojis and letters of other fonts, however many parts they have', () => {
    expect(roomFor(LONGEST_EMOJI.repeat(6))).toMatchObject({ tenths: 0, wide: 6, isDrawn: false });
    expect(roomFor(`4${FAMILY}`)).toMatchObject({ tenths: 5, wide: 1, isDrawn: false });
    expect(roomFor('祝ж')).toMatchObject({ tenths: 0, wide: 2, isDrawn: false });
    expect(roomFor('4️⃣0️⃣')).toMatchObject({ tenths: 0, wide: 2, isDrawn: false });
    expect(roomFor('🇨🇭❤️')).toMatchObject({ tenths: 0, wide: 2, isDrawn: false });
  });

  test('is fixed for a text with characters whose width nobody knows', () => {
    const marks = `A${'\u0301'.repeat(80)}`;
    for (const text of ['﷽', '௵௵', '\u{1242b}', 'नमः', 'سلام', '⸻', 'Ǆ', marks, 'שָׁלוֹם']) {
      expect(roomFor(text), text).toMatchObject({ wide: 0, isDrawn: true });
      // The whole text is one picture, so the browser decides the order of its letters.
      const both = roomFor(`4🎉${text}`);
      expect(both, text).toMatchObject({ wide: 0, isDrawn: true });
      expect(both.tenths, text).toBeGreaterThan(tenths(text));
    }
  });

  test('is the natural one for common symbols', () => {
    for (const text of [
      'm²',
      '¥99',
      '€50',
      'Žižka',
      'Łódź',
      '½',
      '20 °',
      '±1',
      '™',
      'שלום',
      '40 JA'
    ]) {
      expect(roomFor(text).isDrawn, text).toBe(false);
    }
  });

  test('is fixed for letters with an accent that not every font of the app has', () => {
    for (const text of ['Ḧ', 'Ṁ', 'Ḍ', 'Ṇ', 'Ǵ', 'Ȯ', 'ǧ', 'Ấ']) {
      expect(roomFor(text).isDrawn, text).toBe(true);
    }
  });

  test('counts joined emojis like all others, also those that no list has', () => {
    const texts = ['🏳\u200d🌈', '❤\u200d🔥', '👁\u200d🗨', '🐱\u200d👤', '🇽🇽', '★🏽'];
    for (const text of texts) {
      expect(highlightProblem(text.repeat(6)), text).toBeUndefined();
      expect(roomFor(text.repeat(6)).tenths, text).toBe(tenths('葛\u{e0100}'.repeat(6)));
      expect(tenths(`${text.repeat(3)}🎉🎂🥳`), text).toBe(tenths(text.repeat(6)));
    }
  });

  test('never exceeds the largest step in the style sheet', () => {
    const steps =
      readFileSync('src/lib/ui/Figure.svelte', 'utf8').split("[data-whole='").length - 1;
    // Far more than six characters, which no form accepts.
    for (const text of ['௵'.repeat(50), 'W'.repeat(50), `${'நி'.repeat(50)}40`]) {
      expect(Math.floor(tenths(text) / 10), text).toBe(steps);
    }
  });

  test('always has a step in the style sheet', () => {
    const joined = '\u0915\u094d'.repeat(8);
    for (const text of ['葛\u{e0100}', '葛\u0301', '東\u{e0100}', joined, 'ᄀᄀᄀ각']) {
      for (const all of [text.repeat(6), `東京都${text}飾区`, `🎉${text.repeat(5)}`]) {
        expect(roomFor(all).tenths, all).toBeLessThan(80);
      }
    }
    const all = Array.from({ length: 0x3000 }, (_, code) => String.fromCharCode(code + 32));
    for (const character of all) {
      for (const text of [
        character.repeat(6),
        `${character.repeat(5)}௵`,
        `${character}\u0301`.repeat(6)
      ]) {
        // A mark does not belong to a control character, so these are too many.
        if (highlightProblem(text)) continue;
        const { tenths, wide } = roomFor(text);
        if (tenths >= 80 || wide > 6) expect(text).toBe('');
      }
    }
    expect(all).toHaveLength(0x3000);
    // Many thousand texts, which take a while next to other work.
  }, 60_000);

  test('is lower for digits and capital letters without marks', () => {
    for (const text of ['40', 'JA!', '14', '€50', '¥99']) expect(isFlat(text)).toBe(true);
    for (const text of ['ja', 'ÄH', '🎉', 'Q', '1,5', 'Ü40', '']) expect(isFlat(text)).toBe(false);
  });
});

test('a stored highlight that the form would not accept counts as missing', () => {
  for (const text of ['40', 'سلام', '🎉🎉🎉🎉🎉🎉']) expect(shownHighlight(text)).toBe(text);
  const marks = `A${'\u0301'.repeat(MAX_HIGHLIGHT_LENGTH)}`;
  for (const text of [null, undefined, '', ' ', '\u2800', 'W'.repeat(7), 'W'.repeat(100), marks]) {
    expect(shownHighlight(text)).toBeNull();
  }
});

test('a browser that cannot split texts gets the same result', () => {
  const texts = [
    ...[FAMILY, LONGEST_EMOJI, '🏴󠁧󠁢󠁥󠁮󠁧󠁿', '4️⃣0️⃣', '❤️', '🇨🇭🇫🇷', 'e\u0301', '葛\u{e0100}'],
    ...['JA!', 'Ü40', `4${FAMILY}`, 'שָׁלוֹם', 'می\u200cخ']
  ];
  const results = () =>
    texts.map((text) => ({
      text: cleanHighlight(text),
      room: roomFor(text),
      initial: initialOf(text, 'de-CH'),
      problem: highlightProblem(text.repeat(6))
    }));
  const expected = results();
  const { Segmenter } = Intl;
  try {
    Reflect.deleteProperty(Intl, 'Segmenter');
    expect('Segmenter' in Intl).toBe(false);
    expect(results()).toEqual(expected);
  } finally {
    Object.defineProperty(Intl, 'Segmenter', {
      ...{ value: Segmenter, configurable: true, writable: true }
    });
  }
});
