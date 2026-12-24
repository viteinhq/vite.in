// Reads the texts that visitors enter. The database limits their length once more. The live preview
// reads them in the same way, so that it shows what would be stored.

/** Counts characters the way Postgres does. `length` counts most emoji twice. */
export const characters = (text: string) => [...text].length;
export const cut = (text: string, length: number) => [...text].slice(0, length).join('');

/** Finds a character that a reader can see. Joiners and similar ones only belong inside of names. */
const VISIBLE = /[^\s\p{Default_Ignorable_Code_Point}\p{Cf}\u2800]/u;

/** True for a text with something that a reader can see. */
export const isVisible = (text: string) => VISIBLE.test(text);

/** True for a text that is short enough and has something to read. */
export const isReadable = (text: string, maxLength: number) =>
  isVisible(text) && characters(text) <= maxLength;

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

/**
 * Reads what `Checkbox.svelte` sends: always `no`, and `yes` as well when it is checked. Undefined
 * when the form does not have the field.
 */
export const readCheckbox = (form: FormData, name: string): boolean | undefined =>
  form.has(name) ? form.getAll(name).includes('yes') : undefined;

/** The longest text that a number field gives back. */
const MAX_NUMBER = 20;

/** Reads what a number field contains. `parseCount` turns it into a number. */
export const readNumberText = (form: FormData, name: string): string =>
  cut(readLine(form, name), MAX_NUMBER);
