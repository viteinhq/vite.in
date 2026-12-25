import { parse } from 'csv-parse/sync';
import { expect, test } from 'vitest';
import { BYTE_ORDER_MARK, csvCell, csvRows } from './csv.ts';

/** Reads a file the way a spreadsheet does. Fails when it is not well formed. */
const read = (file: string, delimiter = ';') =>
  parse(file, { bom: true, delimiter, record_delimiter: '\r\n' });

test('every text arrives as it is', () => {
  const rows = [
    ['Name', 'Notiz'],
    ['Zoë Müller', 'Sie sagt «ja», er "nein"; mehr, später'],
    ['O’Neil', 'Erste Zeile\nZweite Zeile\n\n- Brot\n- Käse'],
    ['', '🎉 日本語 \u202Eabc\u202C'],
    ['"', '""'],
    ['1+1=2', 'a@b.example']
  ];
  for (const separator of [';', ','] as const) {
    const file = BYTE_ORDER_MARK + csvRows(rows, separator);
    expect(file.endsWith('"\r\n')).toBe(true);
    expect(read(file, separator)).toEqual(rows);
  }
});

test.each([
  ...['=1+1', '+41 79 123', '-1', '@name', '\tx', '\nx', '\rx', '\r\nx'],
  ...['  =1+1', '\u00A0=1', '\u200B=1', '\uFEFF=1', '\u202E=1', ' \n +1', '＝1', '＠x', '\u3000－1']
])('a text that looks like a formula gets an apostrophe: %j', (text) => {
  expect(read(csvCell(text) + '\r\n')).toEqual([[`'${text}`]]);
});

test('no formula begins at a separator inside of a text, whatever a program takes for one', () => {
  // The same as a spreadsheet that expects the other separator.
  for (const text of [
    'x;=HYPERLINK(1)',
    'x,=HYPERLINK(1)',
    'x\n=cmd|1!A',
    'x\t@SUM(1)',
    'x; "=SUM(1)',
    'x;;\n\u200B+SUM(1)',
    'x;+HYPERLINK("https://other.example")',
    'x; - 1+LOG10(1)',
    'x;=1+SUM (1)',
    'x;=-(1)',
    "x;=cmd|' /c calc'!A1",
    "x,@cmd|'x'!A1"
  ]) {
    const [[value = ''] = []] = read(csvCell(text) + '\r\n');
    for (const part of value.split(/[;,\t\n]/)) expect(part).not.toMatch(/^[\s"\u200B]*[=+@-]/);
    expect(value.replaceAll("'", '')).toBe(text.replaceAll("'", ''));
  }
});

test.each([
  'Bring mit:\n- Brot\n- Käse, +1 Salat',
  'Ich freue mich ;-) Bis bald!',
  'Ich bringe:\n- Brot (dunkel)\n- Käse | Wurst',
  'a@b.ch, @anna (Insta)',
  'Wir kommen zu zweit, =) oder zu dritt'
])('a usual note stays as it is: %j', (text) => {
  expect(csvCell(text)).toBe(`"${text}"`);
});

test('a long text takes no time', () => {
  const start = performance.now();
  for (const text of ['\n', ';', ' ', '=', '"', '\u200B', '(;=', '|', 'a|', 'a', 'a(']) {
    csvCell(text.repeat(100_000));
    csvCell(`x;-${text.repeat(100_000)}`);
  }
  expect(performance.now() - start).toBeLessThan(2_000);
});
