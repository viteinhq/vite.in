import { expect, test, describe } from 'vitest';
import { MAX_LIST, type Person } from '#lib/expected.ts';
import { checkRoom, readList, readPerson, repeatedNames, writeList } from './expected-text.ts';

const adult = (name: string): Person => ({ name, isChild: false });
const child = (name: string): Person => ({ name, isChild: true });
const people = (text: string) => readList(text).households.map((household) => household.people);
const problems = (text: string) =>
  readList(text).problems.map(({ line, problem }) => [line, problem]);

describe('a pasted list', () => {
  test('40 lines with households, children, umlauts, bullets and empty lines', () => {
    const text = `
Anna Müller
Tom Weber + Lea Weber + Mia (Kind)

- Zoë Brönnimann
* Jürg Häfliger + Käthi Häfliger
• Åsa Öberg
– François Lefèvre + Chloé Lefèvre (child)
-Nora ohne Abstand
\t- Otto mit Tabulator
   •   Pia mit Leerzeichen
José García-López
Seán O’Brien + Sinéad O’Brien + Oisín (CHILD) + Aoife (kind)

— Łukasz Żółć
· Ðorđe Šimić
▪️ Hans-Peter von Allmen
李小龙
محمد علي
Ελένη Παπαδοπούλου
Анна Каренина + Серёжа (Kind)
山田 太郎 + 山田 花子
1. Ada Lovelace
Kind Meier
Lea (Gotte)
Anna Müller

Dr. med. Eva Roth, Zürich
Ueli "Ueli" Maurer
Max & Moritz
Renée+Noël
Ben(Kind)
Klara  Doppelt
Familie Ämmerli + Finn (Kind) + Lou (Kind)
-

‒ Rosa
― Ida
* - Emil
■ Dora + Fritz-Xaver
Ruben +Yara+ Tim (Kind)`;
    expect(text.trim().split('\n')).toHaveLength(40);
    expect(readList(text).problems).toEqual([]);
    expect(people(text)).toEqual([
      [adult('Anna Müller')],
      [adult('Tom Weber'), adult('Lea Weber'), child('Mia')],
      [adult('Zoë Brönnimann')],
      [adult('Jürg Häfliger'), adult('Käthi Häfliger')],
      [adult('Åsa Öberg')],
      [adult('François Lefèvre'), child('Chloé Lefèvre')],
      [adult('Nora ohne Abstand')],
      [adult('Otto mit Tabulator')],
      [adult('Pia mit Leerzeichen')],
      [adult('José García-López')],
      [adult('Seán O’Brien'), adult('Sinéad O’Brien'), child('Oisín'), child('Aoife')],
      [adult('Łukasz Żółć')],
      [adult('Ðorđe Šimić')],
      [adult('Hans-Peter von Allmen')],
      [adult('李小龙')],
      [adult('محمد علي')],
      [adult('Ελένη Παπαδοπούλου')],
      [adult('Анна Каренина'), child('Серёжа')],
      [adult('山田 太郎'), adult('山田 花子')],
      [adult('1. Ada Lovelace')],
      [adult('Kind Meier')],
      [adult('Lea (Gotte)')],
      [adult('Anna Müller')],
      [adult('Dr. med. Eva Roth, Zürich')],
      [adult('Ueli "Ueli" Maurer')],
      [adult('Max & Moritz')],
      [adult('Renée'), adult('Noël')],
      [child('Ben')],
      [adult('Klara  Doppelt')],
      [adult('Familie Ämmerli'), child('Finn'), child('Lou')],
      [adult('Rosa')],
      [adult('Ida')],
      [adult('Emil')],
      [adult('Dora'), adult('Fritz-Xaver')],
      [adult('Ruben'), adult('Yara'), child('Tim')]
    ]);
  });

  test.each([
    ['Windows', 'Ada\r\nBen'],
    ['an old Mac', 'Ada\rBen'],
    ['a word processor', 'Ada\vBen'],
    ['a page break', 'Ada\fBen'],
    ['Unicode', 'Ada\u2028Ben\u2029'],
    ['a file with a byte order mark', '\uFEFFAda\n\uFEFFBen'],
    ['a chat', '\u200EAda\n\u2068- Ben\u2069'],
    ['a table', 'Ada\t\nBen\t']
  ])('has one household in each line, as written by %s', (_, text) => {
    expect(people(text)).toEqual([[adult('Ada')], [adult('Ben')]]);
  });

  test('keeps what belongs to a name', () => {
    const family = '👨‍👩‍👧 Muster ❤️';
    const persian = 'علی‌رضا';
    const decomposed = 'Mu\u0308ller';
    expect(people([family, persian, decomposed].join('\n'))).toEqual([
      ...[[adult(family)], [adult(persian)], [adult(decomposed)]]
    ]);
    // A tab would be invisible, and without it two words would become one.
    expect(people('Ada\tLovelace')).toEqual([[adult('Ada Lovelace')]]);
    expect(people('A\0d\u0007a')).toEqual([[adult('Ada')]]);
  });

  test('counts lines as the host sees them, and names the one with a problem', () => {
    const { text, households } = readList('\n \n\nAda\n\nBen\n\n');
    expect(text).toBe('Ada\n\nBen');
    expect(households.map(({ line }) => line)).toEqual([1, 3]);
    expect(
      problems(
        [
          'Ada',
          '',
          'Ben +',
          '+ Cleo',
          'Dora + + Emil',
          '(Kind)',
          'Fritz + (child)',
          `${'x'.repeat(80)} + ok`,
          'x'.repeat(81),
          `ok + ${'🎉'.repeat(81)} (Kind)`,
          `- ${'🎉'.repeat(80)} (Kind)`,
          Array(10).fill('a').join('+'),
          Array(11).fill('a').join('+'),
          'Gil + - Hans'
        ].join('\n')
      )
    ).toEqual([
      ...[3, 4, 5, 6, 7].map((line) => [line, 'missing']),
      ...[9, 10].map((line) => [line, 'long']),
      ...[
        [13, 'people'],
        [14, 'bullet']
      ]
    ]);
    expect(readList('Ada\n(Kind)').problems[0]?.start).toBe('(Kind)');
  });

  test.each([
    ...'☐☑☒✓✔◻◼◽◾⬛⬜★☆✱＊\uF0B7',
    ...['☑\uFE0F', '✔\uFE0F', '[ ]', '[x]', '[X]', '[\u00A0]', '- [ ]', '* [x]', '• [X]', '[ ] -']
  ])('begins its lines with %j, which is no part of a name', (bullet) => {
    expect(people(`${bullet} Ada + Mia (Kind)\n${bullet}Ben\n ${bullet}\n`)).toEqual([
      [adult('Ada'), child('Mia')],
      [adult('Ben')]
    ]);
    expect(problems(`Ada + ${bullet} Ben`)).toEqual([[1, 'bullet']]);
    for (const text of [`${bullet} Ada`, `${bullet}Ada`, bullet, ` ${bullet} (Kind)`]) {
      expect(readPerson(text).problem).toBe('bullet');
    }
  });

  test('keeps other signs in brackets, and boxes behind the beginning', () => {
    for (const name of [
      '[]',
      '[y] Ada',
      '[xx] Ada',
      '(x) Ada',
      '[x',
      'Ada [x]',
      'Ada ✓',
      'x] Ada'
    ]) {
      expect(people(name)).toEqual([[adult(name)]]);
    }
  });

  test('is empty when it contains nothing to read', () => {
    for (const text of ['', ' \n\t\n', '-\n*\n• \n---', '\u200B\n\uFEFF\u2060']) {
      expect(readList(text)).toMatchObject({ households: [], problems: [] });
    }
  });

  test('is not read when it is too long', () => {
    expect(readList('a\n'.repeat(MAX_LIST / 2)).isLong).toBe(false);
    const { isLong, households, text } = readList('a\n'.repeat(5 * MAX_LIST) + 'b');
    expect({ isLong, households }).toEqual({ isLong: true, households: [] });
    expect(text).toHaveLength(2 * MAX_LIST);
  });

  test.each([
    ['spaces', `a${' '.repeat(49_000)}b`],
    ['bullets', '- '.repeat(24_000)],
    ['marks', '(Kind)'.repeat(8_000)],
    ['boxes', '[ ] '.repeat(12_000)],
    ['plus signs', '+'.repeat(49_000)],
    ['lines', 'a\n'.repeat(24_000)]
  ])('with very many %s is read at once', (_, text) => {
    const start = performance.now();
    readList(text);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe('a single name', () => {
  test.each([
    ['  Ada ', adult('Ada')],
    ['Mia (Kind)', child('Mia')],
    ['Mia (ChILD) ', child('Mia')],
    ['Mia (Kind) (child)', child('Mia')],
    ['Kind', adult('Kind')],
    ['(Kind) Mia', adult('(Kind) Mia')],
    // A field for one name has no lines.
    ['Ada\r\nLovelace', adult('Ada Lovelace')],
    ['Ada\u2028Lovelace', adult('Ada Lovelace')]
  ])('%j', (text, person) => {
    expect(readPerson(text)).toEqual(person);
  });

  test.each([
    ['', 'missing'],
    ['\u200B', 'missing'],
    ['(Kind)', 'missing'],
    ['Ada + Ben', 'plus'],
    ['- Ada', 'bullet'],
    ['•Ada', 'bullet'],
    ['–', 'bullet'],
    ['x'.repeat(81), 'long'],
    ['🎉'.repeat(81), 'long']
  ])('%j is refused: %s', (text, problem) => {
    expect(readPerson(text).problem).toBe(problem);
  });
});

describe('a downloaded list', () => {
  const list = [[adult('Ada'), child('Mia')], [adult('Ben')]];

  test('is written in the language of the event', () => {
    expect(writeList(list, 'de-CH')).toBe('Ada + Mia (Kind)\nBen\n');
    expect(writeList(list, 'en-GB')).toBe('Ada + Mia (child)\nBen\n');
    expect(writeList([], 'en-GB')).toBe('');
  });

  test('contains exactly what was stored, whatever the names are', () => {
    // Everything that means something in the text, or that is easily lost.
    const parts = [
      ...[
        '-',
        '–',
        '•',
        '*',
        '▪\uFE0F',
        ' ',
        '\t',
        '\u00A0',
        '\uFEFF',
        '\u200B',
        '\u200D',
        '\u200E'
      ],
      ...['\u2068', '\u2069', '\u202E', '\uFE0F', '\u0301', '(Kind)', '(child)', '(', ')', 'Kind'],
      ...[
        'a',
        'B',
        'ü',
        'u\u0308',
        '🎉',
        '.',
        '1',
        ...['[ ]', '[x]', '[X]', '[', ']', 'x', '☐', '☑\uFE0F', '✓', '⬜', '★', '＊', '\uF0B7'],
        '\r',
        '\u2028',
        '\u0085',
        '\0',
        '\uD800',
        'محمد'
      ]
    ];
    let seed = 7;
    const next = (below: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % below;
    };
    const names = Array.from({ length: 20_000 }, () =>
      Array.from({ length: 1 + next(7) }, () => parts[next(parts.length)]).join('')
    );
    const stored = names
      .map(readPerson)
      .filter(({ problem }) => !problem)
      .map(({ name, isChild }) => ({ name, isChild }));
    expect(stored.length).toBeGreaterThan(5_000);
    const households = Array.from({ length: Math.floor(stored.length / 3) }, (_, index) =>
      stored.slice(3 * index, 3 * index + 1 + (index % 3))
    );
    for (const locale of ['de-CH', 'en-GB'] as const) {
      for (let start = 0; start < households.length; start += 100) {
        const some = households.slice(start, start + 100);
        const text = writeList(some, locale);
        expect(people(text)).toEqual(some);
        expect(people(text.replaceAll('\n', '\r\n'))).toEqual(some);
      }
    }
    // A name that was read once stays as it is.
    for (const person of stored)
      expect(readPerson(person.name)).toMatchObject({ name: person.name });
  });
});

test('the note about names that are there more than once', () => {
  const list = ['Anna', 'Ben', ' anna', 'Zoë', 'Zoe\u0308', 'ÜLI'];
  expect(repeatedNames(list, [])).toEqual(['Anna', 'Zoë']);
  expect(repeatedNames(['Üli', 'Cem'], list)).toEqual(['Üli']);
  // Not about what was there before.
  expect(repeatedNames(['Cem'], list)).toEqual([]);
});

test('the limits of the whole list count what is there already', () => {
  const lines = (count: number, size: number) =>
    Array.from({ length: count }, (_, index) => ({
      ...{ line: index + 1, people: Array.from({ length: size }, () => adult('a')) }
    }));
  const nobody = { households: 0, people: 0 };
  expect(checkRoom(lines(200, 1), nobody)).toBeUndefined();
  expect(checkRoom(lines(201, 1), nobody)).toMatchObject({ line: 201, problem: 'households' });
  expect(checkRoom(lines(50, 10), nobody)).toBeUndefined();
  expect(checkRoom(lines(51, 10), nobody)).toMatchObject({ line: 51, problem: 'all' });
  expect(checkRoom(lines(1, 2), { households: 199, people: 498 })).toBeUndefined();
  expect(checkRoom(lines(1, 2), { households: 199, people: 499 })).toMatchObject({
    ...{ line: 1, problem: 'all' }
  });
  expect(checkRoom(lines(2, 1), { households: 199, people: 199 })).toMatchObject({
    ...{ line: 2, problem: 'households' }
  });
});
