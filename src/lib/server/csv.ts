// Writes a table that spreadsheets open directly.

/** Spaces and everything that cannot be seen, the same as for the texts of a form. */
const BLANK = String.raw`\s\p{Default_Ignorable_Code_Point}\p{Cf}\u2800`;
/**
 * What a spreadsheet takes for the beginning of a formula. Some of them skip spaces and invisible
 * characters in front of it, and some also know the wide and small signs of Asian keyboards.
 */
const FORMULA = new RegExp(String.raw`^[${BLANK}]*[=+\-@＝＋－＠﹦﹢﹣﹫]`, 'u');
const CONTROL = /^[\t\r\n]/;

/**
 * Somebody may open a file with commas where semicolons are usual, or the other way round. A text
 * is cut into several cells then. So this also covers the places where a new cell could begin.
 */
const BREAK = /([\t\r\n;,])/;
/** Usual text does not begin with `=` there, so it is always taken for a formula. */
const EQUALS = new RegExp(`^[${BLANK}"]*[=＝﹦]`, 'u');
/** Many lists and greetings begin with these. They only count when a sign of `NEEDED` follows. */
const SIGN = new RegExp(String.raw`^[${BLANK}"]*[+\-@＋－＠﹢﹣﹫]`, 'u');
/**
 * What a formula needs to call something: a bracket after a name, a sheet or file as in `'…'!`,
 * `]…!` or `'…'#$`, or `|`. A bracket with a space in front of it is usual text when it contains
 * only words and whole numbers, and at least one word, like the one in `- Bread (dark)`. Each match
 * is one character long, so that none hides another one. Some invisible characters count as letters,
 * so a name has to end with a visible one. The time only grows with the length of the text then.
 */
const NEEDED = new RegExp(
  [
    String.raw`[\p{L}\p{N}_.](?=[(（])`,
    String.raw`(?![${BLANK}])[\p{L}\p{N}_.](?=[${BLANK}]+[(（](?!(?:\d+ )*[\p{L}\p{M}]+(?: (?:[\p{L}\p{M}]+|\d+))*\)))`,
    String.raw`'(?=[!！])`,
    String.raw`\](?=[^\]]*[!！])`,
    String.raw`#(?=\$)`,
    String.raw`[|｜]`
  ].join('|'),
  'gu'
);

function lastNeeded(text: string): number {
  let last = -1;
  for (const { index } of text.matchAll(NEEDED)) last = index;
  return last;
}

/** One cell. A text that looks like a formula gets an apostrophe, so that it stays a text. */
export function csvCell(value: string): string {
  // The whole rest of the text counts, because not every separator ends a cell. Few texts need
  // this search, and it takes much longer than everything else.
  let last: number | undefined;
  let position = 0;
  const parts = value.split(BREAK).map((part, index) => {
    const isFormula =
      index > 0 &&
      (EQUALS.test(part) || (SIGN.test(part) && (last ??= lastNeeded(value)) > position));
    position += part.length;
    return isFormula ? `'${part}` : part;
  });
  const isText = FORMULA.test(value) || CONTROL.test(value);
  return `"${(isText ? "'" : '') + parts.join('').replaceAll('"', '""')}"`;
}

/** Stands at the beginning of a file and tells Excel that it is UTF-8. */
export const BYTE_ORDER_MARK = '\uFEFF';

export const csvRows = (rows: string[][], separator: ';' | ','): string =>
  rows.map((row) => row.map(csvCell).join(separator) + '\r\n').join('');
