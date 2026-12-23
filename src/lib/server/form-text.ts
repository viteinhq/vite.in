// Reads the texts that visitors enter. The database limits their length once more.

/** Counts characters the way Postgres does. `length` counts most emoji twice. */
export const characters = (text: string) => [...text].length;
export const cut = (text: string, length: number) => [...text].slice(0, length).join('');

/** Finds a character that a reader can see. Joiners and similar ones only belong inside of names. */
const VISIBLE = /[^\s\p{Default_Ignorable_Code_Point}\p{Cf}\u2800]/u;

/** True for a text that is short enough and has something to read. */
export const isReadable = (text: string, maxLength: number) =>
  VISIBLE.test(text) && characters(text) <= maxLength;

/** Reads a field with several lines, without the characters that Postgres cannot store. */
export function readLines(form: FormData, name: string): string {
  const value = form.get(name);
  if (typeof value !== 'string') return '';
  // Browsers send line breaks as two characters.
  const lines = value.replace(/\r\n?/g, '\n');
  return lines.replace(/(?![\n\t])\p{Cc}/gu, '').trim();
}

/** Reads a field with one line. Its value never contains a line break. */
export function readLine(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.replace(/\p{Cc}/gu, '').trim() : '';
}

/** Reads a whole number. Null for everything else, and 0 for a field that is empty or missing. */
export function readCount(form: FormData, name: string): number | null {
  const value = readLine(form, name);
  if (!value) return 0;
  return /^\d{1,3}$/.test(value) ? Number(value) : null;
}
