// Writes a table that spreadsheets open directly.

/**
 * What a spreadsheet takes for the beginning of a formula. Some of them skip spaces and invisible
 * characters in front of it, and some also know the wide signs of Asian keyboards.
 */
const FORMULA = /^[\s\p{Cf}]*[=+\-@＝＋－＠]/u;
const CONTROL = /^[\t\r\n]/;

/**
 * Somebody may open a file with commas where semicolons are usual, or the other way round. A text
 * is cut into several cells then. So this also covers the places where a new cell could begin. The
 * signs that also begin usual text only count before a function or a reference. So a list with
 * `- Bread` in each line stays as it is.
 */
const BREAK = /([\t\r\n;,])/;
const ACTIVE = /^[\s\p{Cf}"]*(?:[=＝]|[+\-@＋－＠].*[(|!])/su;

/** One cell. A text that looks like a formula gets an apostrophe, so that it stays a text. */
export function csvCell(value: string): string {
  const [first = '', ...rest] = value.split(BREAK);
  const inside = rest.map((part) => (ACTIVE.test(part) ? `'${part}` : part)).join('');
  const isText = FORMULA.test(value) || CONTROL.test(value);
  return `"${(isText ? "'" : '') + (first + inside).replaceAll('"', '""')}"`;
}

/** The whole file. The mark at the beginning tells Excel that this is UTF-8. */
export const toCsv = (rows: string[][], separator: ';' | ','): string =>
  '\uFEFF' + rows.map((row) => row.map(csvCell).join(separator) + '\r\n').join('');
