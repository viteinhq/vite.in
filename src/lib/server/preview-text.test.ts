import { Buffer as TextBuffer } from 'harfbuzzjs';
import { describe, expect, test, vi } from 'vitest';
import { THEMES } from '#lib/ui/themes.ts';
import { drawableText, drawText, layOut } from './preview-text.ts';

/** The memory of HarfBuzz, which is outside of the one that Node counts. */
const { fontMemory } = vi.hoisted(() => {
  const memories: WebAssembly.Memory[] = [];
  const { instantiate } = WebAssembly;
  WebAssembly.instantiate = (async (...values: Parameters<typeof instantiate>) => {
    const made = (await instantiate(
      ...values
    )) as unknown as WebAssembly.WebAssemblyInstantiatedSource;
    for (const value of Object.values((made.instance ?? made).exports)) {
      if (value instanceof WebAssembly.Memory) memories.push(value);
    }
    return made;
  }) as unknown as typeof instantiate;
  return {
    fontMemory: () => memories.reduce((sum, { buffer }) => sum + buffer.byteLength, 0)
  };
});

describe.each(THEMES)('the font of %s', (theme) => {
  test.each([
    ['Sommerfest', 'Sommerfest'],
    ['Zoë & Søren: Çok güzel, Łódź, Příští “Fête” – 40 €!', undefined],
    // Written in two characters each, and drawn as one.
    ['Cafe\u0301 u\u0308ber', 'Café über'],
    ['Lena \u{1F389} wird 40 \u{1F382}\u{1F382}', 'Lena wird 40'],
    // A family, a flag, a wave with a skin colour, a heart and a key are one emoji each.
    [
      'A \u{1F468}‍\u{1F469}‍\u{1F467} B \u{1F1E8}\u{1F1ED} C \u{1F44B}\u{1F3FD} D ❤️ E 1️⃣',
      'A B C D E'
    ],
    ['© 2027', '© 2027'],
    // Nobody sees them, and they change the order of the text around them.
    ['Som\u200bmer\u202efest\u2066\u00ad', 'Sommerfest'],
    ['A\u0000B\u001bC\nD', 'ABC D'],
    ['<script>alert("&amp;")</script>', '<script>alert("&amp;")</script>'],
    // An ornament says nothing that would be missing.
    ['Fest \u2741', 'Fest']
  ])('can draw %j', (text, expected) => {
    expect(drawableText(theme, text)).toBe(expected ?? text);
  });

  test.each([
    ['Cyrillic letters', 'День рождения'],
    ['one letter that is missing', 'Party мit Ada'],
    ['Arabic letters', 'عيد ميلاد'],
    ['Chinese characters', '生日'],
    ['nothing but emojis', '\u{1F389}\u{1F382}'],
    ['nothing that anybody sees', '\u200b\u2060'],
    ['half of a character', 'A\ud83c']
  ])('reports %s', (_, text) => {
    expect(drawableText(theme, text)).toBeUndefined();
  });

  const place = { width: 600, height: 300, largest: 160, comfortable: 50 };
  const words = (text: string) => layOut({ theme }, text, place);

  test.each([
    ['a short title', 'Fest'],
    ['120 characters', 'Grosses Fest zum Geburtstag von Ada '.repeat(4).slice(0, 120)],
    ['one word of 120 characters', 'Sommerfest'.repeat(12)],
    ['120 of the widest characters', 'W'.repeat(120)],
    ['many short words', 'a '.repeat(60).trim()],
    ['letters with marks', 'Ǻ'.repeat(120)]
  ])('fits %s into its place', (_, text) => {
    const block = words(text);
    expect(block.width).toBeLessThanOrEqual(place.width);
    expect(block.height).toBeLessThanOrEqual(place.height);
    expect(block.size).toBeGreaterThanOrEqual(16);
  });

  test('breaks a line between words, and inside of one only when it has to', () => {
    expect(words('Sommerfest im Garten').lines.length).toBeGreaterThan(1);
    // The same number of lines as words: none of them is cut.
    const narrow = layOut({ theme }, 'Sommerfest Gartenlaube', { ...place, width: 400 });
    expect(narrow.lines).toHaveLength(2);
    expect(words('Sommerfest'.repeat(12)).lines.length).toBeGreaterThan(1);
  });

  test('draws shapes and no text', () => {
    const title = '<script>alert(1)</script> &amp; "';
    const svg = drawText({ theme }, words(title), { x: 0, y: 0, color: 'black' });
    expect(svg).toMatch(
      /^<g fill="black">(<path transform="[^"<>]+" d="[MLQCZ\d., -]+"\/>)+<\/g>$/
    );
  });
});

test('needs the same memory, however many texts there are', () => {
  const run = (count: number) => {
    for (let index = 0; index < count; index++) {
      for (const theme of THEMES) {
        // One that the font lacks, and one with half of a character, which it reports as well.
        expect(drawableText(theme, `Sommerfest ${index} мit`)).toBeUndefined();
        expect(drawableText(theme, `${index}\ud83c`)).toBeUndefined();
        expect(drawableText(theme, `Fest ${index}`)).toBe(`Fest ${index}`);
      }
    }
  };
  run(10);
  const before = fontMemory();
  expect(before).toBeGreaterThan(0);
  run(1500);
  expect(fontMemory() - before).toBeLessThan(1024 * 1024);
}, 60_000);

test('stays usable after an error', () => {
  const spy = vi.spyOn(TextBuffer.prototype, 'getGlyphInfosAndPositions');
  spy.mockImplementationOnce(() => {
    throw new Error('No glyphs');
  });
  expect(() => drawableText('plakat', 'Sommerfest')).toThrow('No glyphs');
  spy.mockRestore();
  const [line] = layOut({ theme: 'plakat' }, 'Fest', {
    width: 900,
    height: 300,
    largest: 100
  }).lines;
  expect(line?.run.glyphs).toHaveLength(4);
});
