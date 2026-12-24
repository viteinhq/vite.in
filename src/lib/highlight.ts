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

/** The first visible character of a name, as a capital letter. */
export const initialOf = (name: string, locale: string): string =>
  (split(name).find(isVisible) ?? '').toLocaleUpperCase(locale);

/** How wide characters are in the font of `plakat`, in hundredths of their size. */
const WIDTHS: [RegExp, number][] = [
  [/^[\s.,:;'’|·Iijl!]/, 28],
  [/^[1frt]/, 37],
  [/^[\d-]/, 45],
  [/^[mw]/, 68],
  [/^[MW%@]/, 76],
  [/^[a-z]/, 47],
  [/^[!-~]/, 57],
  [/^\p{Script=Latin}/u, 65]
];

/**
 * How much room a short text needs, because a style sheet cannot measure it. Rather a little too
 * much: `tenths` of the font size for characters that the fonts of the app have, and the number of
 * `wide` ones, such as emojis, which come from another font.
 */
export function roomFor(text: string): { tenths: number; wide: number } {
  let [width, wide] = [0, 0];
  for (const character of split(text)) {
    const known = WIDTHS.find(([pattern]) => pattern.test(character));
    if (known) width += known[1];
    else wide++;
  }
  return { tenths: Math.ceil(width / 10), wide };
}

/** True when nothing sticks out above the capital letters or below the line. */
export const isFlat = (text: string): boolean => /^[\dA-PR-Z!+%-]+$/.test(text);
