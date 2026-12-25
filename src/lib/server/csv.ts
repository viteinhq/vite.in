// Writes a table that spreadsheets open directly.

/**
 * What a spreadsheet takes for the beginning of a formula. Some of them skip spaces and invisible
 * characters in front of it, and some also know the wide signs of Asian keyboards.
 */
const FORMULA = /^[\s\p{Cf}]*[=+\-@＝＋－＠]/u;
const CONTROL = /^[\t\r\n]/;

/**
 * Somebody may open a file with commas where semicolons are usual, or the other way round. A text
 * is cut into several cells then. So this also covers the places where a new cell could begin, but
 * only for what a spreadsheet would run there: one of the signs above, and later the name of a
 * function directly in front of a bracket, or `|` and later `!`. After `=`, any bracket counts,
 * because usual text does not begin like that. A list with `- Bread (dark)` stays as it is.
 */
const BREAK = /([\t\r\n;,])/;
const ACTIVE =
  /^[\s\p{Cf}"]*(?:[=＝].*\(|[+\-@＋－＠].*[\p{L}\p{N}_.]\(|[=+\-@＝＋－＠][^|]*\|.*!)/su;

/** One cell. A text that looks like a formula gets an apostrophe, so that it stays a text. */
export function csvCell(value: string): string {
  const [first = '', ...rest] = value.split(BREAK);
  const inside = rest.map((part) => (ACTIVE.test(part) ? `'${part}` : part)).join('');
  const isText = FORMULA.test(value) || CONTROL.test(value);
  return `"${(isText ? "'" : '') + (first + inside).replaceAll('"', '""')}"`;
}

/** Stands at the beginning of a file and tells Excel that it is UTF-8. */
export const BYTE_ORDER_MARK = '\uFEFF';

export const csvRows = (rows: string[][], separator: ';' | ','): string =>
  rows.map((row) => row.map(csvCell).join(separator) + '\r\n').join('');
