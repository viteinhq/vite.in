import { Blob, Buffer as TextBuffer, Face, Feature, Font, shape } from 'harfbuzzjs';
import archivo from './fonts/archivo-900-78.ttf?inline';
import bodoni from './fonts/bodoni-moda-italic-500.ttf?inline';
import bricolage from './fonts/bricolage-grotesque-800.ttf?inline';
import type { Theme } from '#lib/ui/themes.ts';

// Turns text into outlines. So a picture contains no text of anybody, only shapes, and looks the same
// on every system. Nothing here looks for a font anywhere else, neither on the system nor in the
// network: a character that a font does not have is known before anything is drawn.

/** The font of each template, see `fonts/README.md`. */
const SOURCES: Record<Theme, string> = {
  plakat: archivo,
  papiergarten: bricolage,
  briefkarte: bodoni
};
const fonts = new Map<Theme, Font>();

function fontOf(theme: Theme): Font {
  const known = fonts.get(theme);
  if (known) return known;
  const bytes = Buffer.from(SOURCES[theme].replace(/^.*?,/, ''), 'base64');
  const font = new Font(new Face(new Blob(new Uint8Array(bytes)), 0));
  fonts.set(theme, font);
  return font;
}

/** Letters that are set closer than the font does would not match its ligatures. */
const FEATURES = [new Feature('liga', 0)];

interface Glyph {
  id: number;
  x: number;
  y: number;
}
/** A piece of text in one line. All lengths are parts of the font size. */
interface Run {
  glyphs: Glyph[];
  width: number;
}

function shapeText(theme: Theme, text: string, tracking: number): Run {
  const font = fontOf(theme);
  const { upem } = font.face;
  const buffer = new TextBuffer();
  buffer.addText(text);
  buffer.guessSegmentProperties();
  shape(font, buffer, FEATURES);
  let at = 0;
  const glyphs = buffer.getGlyphInfosAndPositions().map((glyph): Glyph => {
    const { codepoint: id, xAdvance = 0, xOffset = 0, yOffset = 0 } = glyph;
    const x = at + xOffset / upem;
    // A mark stands on its letter and takes no room of its own.
    at += xAdvance === 0 ? 0 : xAdvance / upem + tracking;
    return { id, x, y: yOffset / upem };
  });
  return { glyphs, width: Math.max(at - tracking, 0) };
}

const segments = (text: string) =>
  Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment);

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u20e3/u;
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}]/gu;
/** Ornaments, which can be missing without changing what the text says. */
const ORNAMENT = /^\p{So}/u;

/**
 * The text as the font of a template can draw it. Emojis and ornaments that it does not have are
 * left out. Undefined when letters are missing, or when nothing is left.
 */
export function drawableText(theme: Theme, text: string): string | undefined {
  const isKnown = (part: string) => shapeText(theme, part, 0).glyphs.every(({ id }) => id !== 0);
  let result = '';
  for (const segment of segments(text.replace(/\s/g, ' ').normalize('NFC'))) {
    const plain = segment.replace(INVISIBLE, '');
    // Some signs, such as ©, count as an emoji, but are part of the fonts.
    if (EMOJI.test(segment) && (plain !== segment || !isKnown(plain))) continue;
    if (isKnown(plain)) result += plain;
    else if (!ORNAMENT.test(plain)) return undefined;
  }
  result = result.replace(/ +/g, ' ').trim();
  return result === '' ? undefined : result;
}

export interface Style {
  theme: Theme;
  /** Added to the room of every letter, as a part of the font size. */
  tracking?: number;
}
export interface Place {
  width: number;
  height: number;
  /** The font size at most. */
  largest: number;
  /** Below this size, a word may break anywhere to stay larger. */
  comfortable?: number;
  /** The distance of two lines, as a part of the font size. */
  leading?: number;
  /** No more lines than this. */
  lines?: number;
}
export interface TextBlock {
  size: number;
  leading: number;
  lines: { run: Run; width: number }[];
  width: number;
  height: number;
}

/** The room above the line for capital letters, and below it for others, as parts of the size. */
export const CAPITALS = 0.7;
const BELOW = 0.2;

/** Where a line may end: behind a space, a hyphen, a dash or a slash. */
const words = (text: string) => text.match(/[^\s/–—-]*(?:[/–—-]+|\s+|$)/gu)?.filter(Boolean) ?? [];

/**
 * Fills lines up to a width. Undefined when a word is longer than that, unless `anywhere` allows to
 * break it.
 */
function breakLines(
  parts: string[],
  limit: number,
  measure: (text: string) => number,
  anywhere: boolean
): string[] | undefined {
  const lines: string[] = [];
  let line = '';
  const fits = (text: string) => measure(text.trimEnd()) <= limit;
  for (const word of parts) {
    if (fits(line + word)) {
      line += word;
      continue;
    }
    if (line) lines.push(line.trimEnd());
    line = '';
    if (fits(word)) line = word;
    else if (!anywhere) return undefined;
    else {
      for (const letter of segments(word)) {
        if (line && !fits(line + letter)) {
          lines.push(line.trimEnd());
          line = '';
        }
        line += letter;
      }
    }
  }
  return line.trim() ? [...lines, line.trimEnd()] : lines;
}

/** The smallest text that is drawn. Even 120 of the widest letters fit into every place with it. */
const SMALLEST = 16;

/** Finds the largest size with which a text fits into its place, and lines of similar length. */
export function layOut({ theme, tracking = 0 }: Style, text: string, place: Place): TextBlock {
  const { width, height, largest, comfortable = 0, leading = 1, lines: most = Infinity } = place;
  const widths = new Map<string, number>();
  const measure = (part: string) => {
    const known = widths.get(part);
    if (known !== undefined) return known;
    const found = shapeText(theme, part, tracking).width;
    widths.set(part, found);
    return found;
  };
  const parts = words(text);
  const heightOf = (count: number) => (count - 1) * leading + CAPITALS + BELOW;
  const attempt = (size: number, anywhere: boolean) => {
    const lines = breakLines(parts, width / size, measure, anywhere);
    return lines && lines.length <= most && heightOf(lines.length) * size <= height
      ? lines
      : undefined;
  };
  const find = (from: number, to: number, anywhere: boolean) => {
    for (let size = from; size > to; size -= 2) {
      const lines = attempt(size, anywhere);
      if (lines) return { size, lines };
    }
    return undefined;
  };
  const { size, ...found } = find(largest, comfortable, false) ??
    find(largest, SMALLEST, true) ?? {
      size: SMALLEST,
      lines: breakLines(parts, width / SMALLEST, measure, true) ?? [text]
    };

  // As narrow as possible with the same number of lines, so that no last line has a single word. If
  // a word had to break, everything stays as it is.
  let { lines } = found;
  let [low, high] = [0, width / size];
  for (let step = 0; step < 12; step++) {
    const middle = (low + high) / 2;
    const narrower = breakLines(parts, middle, measure, false);
    if (narrower?.length === found.lines.length) [lines, high] = [narrower, middle];
    else low = middle;
  }
  const runs = lines.map((line) => {
    const run = shapeText(theme, line, tracking);
    return { run, width: run.width * size };
  });
  return {
    ...{ size, leading, lines: runs },
    width: Math.max(...runs.map((line) => line.width)),
    height: heightOf(runs.length) * size
  };
}

const round = (value: number) => Math.round(value * 100) / 100;

/** Draws a block as SVG. `y` is the upper edge of the capital letters in the first line. */
export function drawText(
  { theme }: Style,
  { size, leading, lines }: TextBlock,
  { x, y, color, align = 'start' }: { x: number; y: number; color: string; align?: Align }
): string {
  const font = fontOf(theme);
  const scale = size / font.face.upem;
  const drawn = lines.map(({ run, width }, index) => {
    const left = x - width * SHIFT[align];
    const line = y + (CAPITALS + index * leading) * size;
    return run.glyphs
      .map(({ id, x, y }) => {
        const outline = font.glyphToPath(id);
        const place = `translate(${round(left + x * size)} ${round(line - y * size)})`;
        // Fonts count upwards.
        return outline && `<path transform="${place} scale(${scale} ${-scale})" d="${outline}"/>`;
      })
      .join('');
  });
  return `<g fill="${color}">${drawn.join('')}</g>`;
}
type Align = 'start' | 'center' | 'end';
const SHIFT: Record<Align, number> = { start: 0, center: 0.5, end: 1 };
