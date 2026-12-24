import { isVisible } from './form-text.ts';

// The highlight of an invitation, such as `40` or `JA!`, and what stands in its place when the host
// has not chosen one.

/** The most characters as a reader counts them. An emoji is one, however many parts it has. */
export const MAX_HIGHLIGHT = 6;
/**
 * The most parts of the text, in the units of JavaScript. A single character can have any number of
 * them. Six of the longest emojis need 90.
 */
export const MAX_HIGHLIGHT_LENGTH = 100;

/** Splits a text into the characters a reader sees. */
function split(text: string): string[] {
  // Only the live preview runs in browsers that may not know this yet. The server always does.
  if (!('Segmenter' in Intl)) return [...text];
  return Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment);
}

/** Why a highlight cannot be accepted: too many characters, or too many parts in a few of them. */
export function highlightProblem(text: string): 'long' | 'complex' | undefined {
  if (split(text).length > MAX_HIGHLIGHT) return 'long';
  return text.length > MAX_HIGHLIGHT_LENGTH ? 'complex' : undefined;
}

/** Characters that never show anything and that no other character needs. */
const USELESS =
  /(?![\u034f\u115f\u1160\u200c\u200d\p{Variation_Selector}\u{e0020}-\u{e007f}])\p{Default_Ignorable_Code_Point}/gu;

/**
 * Removes what nobody sees, so that it does not count. Joiners, variants and the parts of flags stay
 * as long as they belong to a character: emojis and several scripts need them.
 */
export function cleanHighlight(text: string): string {
  const rest = text.replace(USELESS, '');
  // Too long in any case, and without the segmenter, a joiner would look like a character.
  const isSplit = rest.length <= 2 * MAX_HIGHLIGHT_LENGTH && 'Segmenter' in Intl;
  const seen = isSplit
    ? split(rest).filter((character) => isVisible(character) || /^\s/.test(character))
    : [rest];
  return seen.join('').replace(/\s+/g, ' ').trim();
}

/** Knows every emoji that systems have to draw as one picture. Older browsers do not. */
const EMOJI = (() => {
  try {
    return new RegExp('^\\p{RGI_Emoji}$', 'v');
  } catch {
    return undefined;
  }
})();

/** What can stand for a name: a letter, a digit or an emoji, but no quotation mark. */
const isTelling = (character: string) =>
  /^(?:[\p{L}\p{N}\p{Extended_Pictographic}]|\p{Regional_Indicator}{2})/u.test(character);

/** The first letter, digit or emoji of a name, else its first visible character. One in any case. */
export function initialOf(name: string, locale: string): string {
  const visible = split(name).filter(isVisible);
  const initial = visible.find(isTelling) ?? visible[0] ?? '';
  const capital = initial.toLocaleUpperCase(locale);
  // A few letters have two capitals, such as SS.
  return split(capital).length > 1 ? initial : capital;
}

/** What the fonts of the app have beside the letters of ASCII with an accent. */
const OTHER_KNOWN = /^[ßØøÆæŒœÐðĐđŁłıÞþ¡¿«»‹›‘’‚“”„–—…•·€£©®×÷°§]$/;

/** How wide characters are in the font of `plakat`, in hundredths of their size. */
const WIDTHS: [RegExp, number][] = [
  [/^[\s.,:;'’‘‚|·Iijlıł!¡]/, 28],
  [/^[1frt]/, 37],
  [/^[\d-]/, 45],
  [/^[mwœæ&…—©®]/, 68],
  [/^[MW%@ŒÆ]/, 78],
  [/^[a-z]/, 47],
  [/^/, 57]
];
/** The accent of a small letter can stand beside it, as in `ľ`. */
const ACCENT = 5;

/** The width of a character that the fonts of the app have. */
function knownWidth(character: string): number | undefined {
  const composed = character.normalize('NFC');
  if (/^\s$/.test(composed)) return 28;
  if ([...composed].length !== 1) return;
  const base = OTHER_KNOWN.test(composed) ? composed : composed.normalize('NFD').charAt(0);
  if (
    base === composed ? !/^[ -~]$/.test(base) && !OTHER_KNOWN.test(base) : !/^[A-Za-z]$/.test(base)
  )
    return;
  // With two or more accents, such as in Vietnamese, not every font has the letter.
  if (composed.normalize('NFD').length > 2) return;
  const width = WIDTHS.find(([pattern]) => pattern.test(base))?.[1];
  return width && width + (base === composed || /[A-Z]/.test(base) ? 0 : ACCENT);
}

/** Characters of other fonts, which are never wider than `--wide-character`. */
const isWide = (character: string) =>
  EMOJI?.test(character) === true ||
  /^(?:[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}가-힣Α-Ωα-ωΆ-ώЀ-џҐґא-ת])$/u.test(
    character.normalize('NFC')
  );

/** The usual width of a letter whose real width is not known, and of a symbol. */
const LETTER = 0.6;
const SYMBOL = 1;

export interface FigurePart {
  text: string;
  /** Has to be drawn exactly this long, in font sizes, because its own width is not known. */
  length?: number;
}

export interface FigureRoom {
  /** For characters that the fonts of the app have, in tenths of the font size. */
  tenths: number;
  /** The number of characters from other fonts whose width has a limit, such as emojis. */
  wide: number;
  /** For everything else, in font sizes. */
  fitted: number;
  parts: FigurePart[];
}

/**
 * How much room a short text needs, because a style sheet cannot measure it. Rather a little too
 * much. Some characters are ten times as wide as others, and each system has its own fonts for them.
 * So nobody measures or lists those: they get a fixed length instead.
 */
export function roomFor(text: string): FigureRoom {
  let [width, wide] = [0, 0];
  const parts: FigurePart[] = [];
  for (const character of split(text)) {
    const known = knownWidth(character);
    const isKnown = known !== undefined || isWide(character);
    if (known !== undefined) width += known;
    else if (isKnown) wide++;
    const length = isKnown ? undefined : /^\p{L}/u.test(character) ? LETTER : SYMBOL;
    const last = parts.at(-1);
    if (last && (last.length === undefined) === isKnown) {
      last.text += character;
      if (last.length !== undefined && length) last.length += length;
    } else parts.push({ text: character, ...(length && { length }) });
  }
  const fitted = Math.ceil(parts.reduce((sum, { length = 0 }) => sum + length, 0));
  return { tenths: Math.ceil(width / 10), wide, fitted, parts };
}

/** True when nothing sticks out above the capital letters or below the line. */
export const isFlat = (text: string): boolean => /^[\dA-PR-Z!+%-]+$/.test(text);
