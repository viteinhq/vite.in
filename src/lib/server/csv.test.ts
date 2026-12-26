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
  ...[
    '  =1+1',
    '\u00A0=1',
    '\u200B=1',
    '\uFEFF=1',
    '\u202E=1',
    ' \n +1',
    '＝1',
    '＠x',
    '\u3000－1'
  ],
  ...['\u3164=1', '\u2800=1', '\u115F=1', '\u034F=1', '\uFE0F=1', '\u{E0100}=1'],
  ...['﹦1', '﹢1', '﹣1', '﹫x']
])('a text that looks like a formula gets an apostrophe: %j', (text) => {
  expect(read(csvCell(text) + '\r\n')).toEqual([[`'${text}`]]);
});

/** Splits the value of a cell where some program could take the beginning of a new cell. */
const partsOf = (value: string) => value.split(/[;,\t\r\n]/);

test.each([
  ...['x;=HYPERLINK(1)', 'x,=HYPERLINK(1)', 'x\n=cmd|1!A', 'x\t@SUM(1)', 'x; "=SUM(1)'],
  ...['x;;\n\u200B+SUM(1)', 'x;+HYPERLINK("https://other.example")', 'x; - 1+LOG10(1)'],
  ...['x;=1+SUM (1)', 'x;=-(1)', "x;=cmd|' /c calc'!A1", "x,@cmd|'x'!A1"],
  ...["x,=cmd|'/c calc;x'!A1", "x,+cmd|'/c a;b'!A1", "x,='\\\\srv.example\\s\\[b.xlsx]T'!A1"],
  ...["x,='file:///etc/passwd'#$passwd.A1", 'x,=1+{1;2}+SUM(A1)', 'x;=A1&B2', 'x;+SUM (1)'],
  ...['x;+HYPERLINK（1）', "x;+'http://evil/[a.xls]S'!A1", 'x;+[b.xls]S!A1', 'x;＋SUM（1）'],
  ...["x;+'file:///a'#$b.A1", 'x;+1,2;SUM(1)', 'x;+Brot (dunkel)+SUM (A1)', 'x;+1;]+SUM(1)!'],
  ...['x;-SUM\u200B (1)', 'x;-RAND ()', 'x;＝1', 'x, =) y'],
  ...["x;+'C:\\b.xls'!N", 'x;+Käse | Wurst', 'x;- Stühle (12)', 'x;\u200B=1', 'x; "+SUM(1)'],
  ...['x;\u3164=1', 'x,\u2800+SUM(1)', 'x;\u{E0100}=1', 'x;﹦1', 'x;﹣SUM(1)'],
  // What a formula needs may also stand in front of the separator, but then it does not count.
  ...['Anna(nett);-SUM(1)', 'x|y;+cmd|1', 'x;﹢SUM(1)', 'x;﹫SUM(1)'],
  ...['x;-SUM\u2800(1)', 'x;-SUM\u034F (1)', 'x;-SUM\u3164 \uFE0F(1)']
])('nothing after a separator inside of a text is a formula: %j', (text) => {
  // The same as a spreadsheet that expects the other separator.
  const [[value = ''] = []] = read(csvCell(text) + '\r\n');
  const [, second = ''] = partsOf(value.replace(/^(x)[;,\t\n\u200B]+/, '$1;'));
  expect(second).toMatch(/^'/);
  for (const part of partsOf(value)) expect(part).not.toMatch(/^[\s"\u200B]*[=＝]/);
  expect(value.replaceAll("'", '')).toBe(text.replaceAll("'", ''));
});

test.each([
  'Bring mit:\n- Brot\n- Käse, +1 Salat',
  'Ich freue mich ;-) Bis bald!',
  'Ich bringe:\n- Brot (dunkel)\n- Käse und Wurst',
  'Ich bringe:\n- Kuchen (12 Stück)\n- Salat (ohne Ei)\n\nBis bald (um 8)!',
  'a@b.ch, @anna (Insta)',
  'Schade ;-( Alles Gute, -Mia!',
  'Anna(nett);- Brot'
])('a usual note stays as it is: %j', (text) => {
  expect(csvCell(text)).toBe(`"${text}"`);
});

test('a long text takes no time', () => {
  const start = performance.now();
  for (const text of [
    '\n',
    ';',
    ' ',
    '=',
    '"',
    '\u200B',
    '(;=',
    '|',
    'a|',
    'a',
    'a(',
    ']',
    "'",
    'a ',
    'a (',
    '(a ',
    ';+',
    ';+a(',
    '\u3164',
    'a\u3164',
    'a\u3164(',
    '\u2800(',
    'a\uFE0F'
  ]) {
    csvCell(text.repeat(100_000));
    csvCell(`x;-${text.repeat(100_000)}`);
  }
  expect(performance.now() - start).toBeLessThan(2_000);
});
