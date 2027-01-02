import { describe, expect, test } from 'vitest';
import { createMatcher, MAX_STEPS, type Suggestion } from './matching.ts';

// Package 2.2: which household a response probably belongs to.

/** Each text is a household, with a plus sign between its people. Its place is its ID. */
const listOf = (texts: string[]) =>
  texts.map((text, index) => ({
    id: String(index),
    people: text.split(' + ').map((name) => ({ name }))
  }));
const suggest = (list: string[], own: string, ...companions: string[]) =>
  createMatcher(listOf(list))({ own, companions }).suggestion;
/** A short text such as `certain 0` or `several 0 2`. */
const said = (suggestion: Suggestion | undefined) =>
  suggestion ? [suggestion.level, ...suggestion.households].join(' ') : 'nothing';

const LEVELS = { certain: 'certain 0', likely: 'likely 0', nothing: 'nothing' };

describe('two names', () => {
  test.each<[string, string, keyof typeof LEVELS]>([
    // The full name, however it is written.
    ['Anna Müller', 'anna mueller', 'certain'],
    ['Anna Müller', 'Anna Muller', 'certain'],
    ['Anna Müller', 'ANNA MÜLLER', 'certain'],
    ['Anna Müller', 'Müller Anna', 'certain'],
    ['Anna Müller', '  Anna   Müller ', 'certain'],
    ['Anna Müller', 'Müller, Anna', 'certain'],
    ['Anna Müller', 'Anna Mu\u0308ller', 'certain'],
    ['Anna Müller', 'Ａｎｎａ　Ｍüller', 'certain'],
    ['Anna Müller', 'Anna Mül\u00ADler', 'certain'],
    ['Anna Müller', 'Anna Müller 🎉', 'certain'],
    ['Jörg Müller', 'Joerg Muller', 'certain'],
    ['Ömer Çelik', 'oemer celik', 'certain'],
    ['Käthi Bär', 'Kaethi Baer', 'certain'],
    ['Thomas Strauß', 'Thomas Strauss', 'certain'],
    ['Thomas STRAUẞ', 'Thomas Strauss', 'certain'],
    ['Renée Léger', 'Renee Leger', 'certain'],
    ['Łukasz Dąbrowski', 'Lukasz Dabrowski', 'certain'],
    ['Søren Kjær', 'Soeren Kjaer', 'certain'],
    ['Zoë Šarić', 'Zoe Saric', 'certain'],
    // Double names, and signs inside of names.
    ['Anna-Lena Müller', 'Anna Lena Müller', 'certain'],
    ['Anna Müller-Meier', 'Meier Müller Anna', 'certain'],
    ['Anna Müller‑Meier', 'Anna Müller - Meier', 'certain'],
    ["Liam O'Brien", 'Liam O’Brien', 'certain'],
    ["Liam O'Brien", 'Liam OBrien', 'certain'],
    ["Chiara D'Angelo", 'Chiara D`Angelo', 'certain'],
    ['Anna B. Müller', 'Anna B Müller', 'certain'],
    ['María José García López', 'Garcia Lopez Maria Jose', 'certain'],
    // Names without Latin letters.
    ['Анна Иванова', 'иванова анна', 'certain'],
    ['Алёна Петрова', 'Алена Петрова', 'certain'],
    ['Νίκος Παπαδόπουλος', 'ΝΙΚΟΣ ΠΑΠΑΔΟΠΟΥΛΟΣ', 'certain'],
    ['محمد علي', 'علي محمد', 'certain'],
    ['王 伟', '伟 王', 'certain'],
    ['김 민준', '김 민준', 'certain'],
    ['राम शर्मा', 'राम शर्मा', 'certain'],
    ['राम शर्मा', 'रीमा शर्मा', 'nothing'],
    ['かな やまだ', 'がな やまだ', 'nothing'],
    ['Анна Иванова', 'Анна Петрова', 'nothing'],
    ['王 伟', '李 伟', 'nothing'],

    // A part of the name.
    ['Anna Müller', 'Anna M.', 'likely'],
    ['Anna Müller', 'anna m', 'likely'],
    ['Anna Müller', 'M. Anna', 'likely'],
    ['Anna Müller', 'Anna Mü', 'likely'],
    ['Anna Müller', 'Anna Mue', 'likely'],
    ['Anna Müller', 'A. Müller', 'likely'],
    ['Anna M.', 'Anna Müller', 'likely'],
    ['Anna M.', 'Anna M.', 'likely'],
    ['Anna Müller', 'Anna', 'likely'],
    ['Anna', 'Anna Müller', 'likely'],
    ['Anna', 'Anna', 'likely'],
    ['Anna-Lena', 'Anna-Lena', 'likely'],
    ['Anna-Lena', 'Anna Lena', 'likely'],
    ['Anna Müller', 'Anna Maria Müller', 'likely'],
    ['Anna Müller-Meier', 'Anna Müller', 'likely'],
    ['Anna Müller', 'Anna Müller (Tante)', 'likely'],
    ['王伟', '王伟', 'likely'],
    ['陈 伟明', '陈 伟', 'likely'],
    ['Анна Иванова', 'Анна И.', 'likely'],
    ['Gast 1', 'Gast 1', 'likely'],

    // Somebody else, or nobody at all.
    ['Anna Müller', 'Anna Weber', 'nothing'],
    ['Anna Müller', 'Beat Müller', 'nothing'],
    ['Anna Mueller', 'Anna Muller', 'nothing'],
    ['Anna Müller', 'Ana Müller', 'nothing'],
    ['Anna Müller', 'Anna Mülller', 'nothing'],
    ['Anna Müller', 'Anna W.', 'nothing'],
    ['Anna Müller', 'A. M.', 'nothing'],
    ['Anna Müller', 'A', 'nothing'],
    ['Anna Müller', 'Ann', 'nothing'],
    ['Paula Müller', 'Paul Müller', 'nothing'],
    ['Anna Maria Müller', 'Anna Lena Müller', 'nothing'],
    ['Anna Maria', 'Anna M. Weber', 'nothing'],
    ['Anna Müller', 'Anna M. Weber', 'nothing'],
    ['Annalena Müller', 'Anna-Lena Müller', 'nothing'],
    ['Gast 1', 'Gast 2', 'nothing'],
    ['Gast 1', 'Gast 12', 'nothing'],
    ['12', '12', 'nothing'],
    ['🎉', '🎉', 'nothing'],
    ['?', '?', 'nothing'],
    ['- -', '.', 'nothing'],
    ['Anna Müller', '', 'nothing'],
    ['\u0301', '\u0301', 'nothing']
  ])('«%s» on the list and «%s» are %s', (stored, sent, level) => {
    expect(said(suggest([stored, 'Someone Different'], sent))).toBe(LEVELS[level]);
    // It makes no difference which of the two stands on the list.
    expect(said(suggest([sent, 'Someone Different'], stored))).toBe(LEVELS[level]);
  });

  test('never match when they have more words than names have', () => {
    const long = Array.from({ length: 20 }, (_, index) => `w${index}a`).join(' ');
    expect(said(suggest([long], long))).toBe('nothing');
  });
});

describe('several households', () => {
  const LIST = ['Anna Müller + Tom Weber', 'Anna Weber', 'Beat Roth', 'Anna Müller', 'Zoë Roth'];

  test('with the same name are a choice', () => {
    expect(said(suggest(LIST, 'Anna Müller'))).toBe('several 0 3');
    expect(said(suggest(LIST, 'Anna'))).toBe('several 0 1 3');
    expect(said(suggest(LIST, 'Roth'))).toBe('several 2 4');
    expect(said(suggest(LIST, 'Anna W.'))).toBe('likely 1');
  });

  test('do not count when the name is exactly the one of somebody else', () => {
    expect(said(suggest(['Anna', 'Anna M.', 'Anna Müller'], 'Anna Müller'))).toBe('certain 2');
    expect(said(suggest(['Anna', 'Anna M.', 'Beat'], 'Anna Müller'))).toBe('several 0 1');
  });

  test('that fit equally well are a choice, in whatever way each one is written', () => {
    const LONG = ['Jörg Käthi Jürg Bär', 'Joerg Kathi Jurg Baer'];
    expect(said(suggest(LONG, 'Jörg Käthi Jürg Bär'))).toBe('several 0 1');
    expect(said(suggest(LONG, 'Joerg Kathi Jurg Baer'))).toBe('several 0 1');
    expect(said(suggest([...LONG, 'Joerg Kaethi'], 'Joerg Kaethi Juerg Baer'))).toBe('certain 0');
    expect(said(suggest([...LONG, 'Jorg Kathi Juerg Bar'], 'Jörg Käthi Jürg Bär'))).toBe(
      'several 0 1 2'
    );
    expect(said(suggest(['Anna-Lena', 'Anna Lena'], 'Anna Lena'))).toBe('several 0 1');
    expect(said(suggest(['Anna-Lena', 'Anna Lena'], 'Anna-Lena'))).toBe('several 0 1');
    expect(said(suggest(['Anna-Lena', 'Anna Lena Roth'], 'Anna Lena Roth'))).toBe('certain 1');
    // Each «Müller» can stand for one of the other two, but not both of them for the same one.
    const pair = 'Mueller Müller';
    expect(said(suggest([pair, 'Beat'], 'Müller Muller'))).toBe('certain 0');
    expect(said(suggest([pair, 'Beat'], 'Muller Müller'))).toBe('certain 0');
    expect(said(suggest([pair, 'Beat'], 'Muller Muller'))).toBe('nothing');
    // The first one that fits has to change its place for the second one.
    expect(said(suggest(['Müller Muller', 'Beat'], 'Müller Mueller'))).toBe('certain 0');
  });

  test('with two people of this name in the same one are no choice', () => {
    expect(said(suggest(['Anna Müller + Anna Weber', 'Beat'], 'Anna'))).toBe('likely 0');
    expect(said(suggest(['Anna Müller + Anna Müller', 'Beat'], 'Anna Müller'))).toBe('certain 0');
  });
});

describe('the names of companions', () => {
  const LIST = ['Anna Müller + Tom Weber', 'Anna Müller + Lea', 'Beat Roth', 'Tom Keller'];

  test('count as much as the name of the response', () => {
    expect(said(suggest(LIST, 'Somebody Else', 'Beat Roth'))).toBe('certain 2');
    expect(said(suggest(LIST, 'Somebody Else', 'Beat'))).toBe('likely 2');
    expect(said(suggest(LIST, 'Somebody Else', 'Nobody Known'))).toBe('nothing');
  });

  test('give way to a stronger name, wherever they point to', () => {
    expect(said(suggest(LIST, 'Beat Roth', 'Lea'))).toBe('certain 2');
    expect(said(suggest(LIST, 'Beat Roth', 'Anna', 'Tom'))).toBe('certain 2');
  });

  test('can only narrow down a choice, which is never certain then', () => {
    expect(said(suggest(LIST, 'Anna Müller', 'Lea'))).toBe('likely 1');
    expect(said(suggest(LIST, 'Anna Müller', 'Tom'))).toBe('likely 0');
    expect(said(suggest(LIST, 'Anna Müller', 'Tom Weber'))).toBe('likely 0');
    expect(said(suggest(LIST, 'Anna', 'Lea'))).toBe('likely 1');
    expect(said(suggest(LIST, 'Anna Müller', 'Beat'))).toBe('several 0 1');
    expect(said(suggest(LIST, 'Anna Müller', 'Tom', 'Lea'))).toBe('several 0 1');
    expect(said(suggest([...LIST, 'Anna Müller'], 'Anna Müller', 'Nobody'))).toBe('several 0 1 4');
  });

  test('of several households are a choice', () => {
    expect(said(suggest(LIST, 'Beat Roth', 'Tom Keller'))).toBe('several 2 3');
    expect(said(suggest(LIST, 'Somebody Else', 'Beat Roth', 'Tom Keller'))).toBe('several 2 3');
    expect(said(suggest(LIST, 'Beat', 'Lea'))).toBe('several 1 2');
  });

  test('never outvote the name of the response', () => {
    // Lea is only expected with Anna, and brings somebody of another household.
    expect(said(suggest(LIST, 'Lea', 'Beat Roth'))).toBe('several 1 2');
    expect(said(suggest(LIST, 'Lea K.', 'Beat Roth'))).toBe('several 1 2');
    // Tom is expected in two households, and one of them is the one of the companion.
    expect(said(suggest(LIST, 'Tom', 'Tom Keller'))).toBe('certain 3');
    expect(said(suggest(LIST, 'Beat', 'Anna Müller'))).toBe('several 0 1 2');
  });
});

test('an empty list suggests nothing', () => {
  expect(said(suggest([], 'Anna Müller'))).toBe('nothing');
});

describe('the steps for a response', () => {
  const letters = (n: number) =>
    String.fromCharCode(97 + (n % 26), 97 + (Math.floor(n / 26) % 26), 97 + (n % 7));
  const count = (size: number, text: (n: number) => string) =>
    Array.from({ length: size }, (_, n) => text(n)).join(' ');
  const middle = (n: number) => String.fromCharCode(97 + n);
  /** What stands on the list for each person, and what the names of the responses are. */
  const CASES: Record<string, [(n: number) => string, (n: number) => string]> = {
    'twelve words that begin in the same way': [
      (n) => `mü ${count(11, (k) => `m${middle(k)}a${letters(n)}`)}`,
      (n) => `mü ${count(10, (k) => `m${middle(k)}a.`)} mx${letters(n)}.`
    ],
    'three words that begin in the same way': [
      (n) => `mü maa${letters(n)} mba${letters(n)}`,
      (n) => `mü maa. mx${letters(n)}.`
    ],
    'twelve words with two spellings': [
      (n) => count(12, (k) => `${(n >> (k % 9)) & 1 ? 'mü' : 'mue'}${'m'.repeat(k % 3)}`),
      (n) => count(12, (k) => `${(n >> (k % 9)) & 1 ? 'mü' : 'mu'}${'m'.repeat(k % 3)}`)
    ],
    'a sign that stands for several words': [
      (n) => `\uFDFA \uFDFA ${letters(n)}`,
      (n) => `\uFDFA \uFDFA ${letters(n + 1)}.`
    ],
    'only signs that stand for several words': [(n) => `\uFDFA ${n}`, () => '\uFDFA'.repeat(80)],
    'one family name and the longest words': [
      (n) => `Müller ${letters(n)} ${'ä'.repeat(60)}`,
      (n) => `${letters(n + 1)}x müller ${'ä'.repeat(60)}`
    ]
  };
  const hardListOf = (name: (n: number) => string) =>
    Array.from({ length: 50 }, (_, index) =>
      Array.from({ length: 10 }, (_, n) => name(index * 10 + n)).join(' + ')
    );

  test.each(Object.entries(CASES))('are limited with %s', (_, [stored, sent]) => {
    const match = createMatcher(listOf(hardListOf(stored)));
    const results = Array.from({ length: 50 }, (_, n) => {
      const companions = Array.from({ length: 10 }, (_, at) => sent(50 + n * 10 + at));
      return match({ own: sent(n), companions });
    });
    for (const { steps, isFinished, suggestion } of results) {
      expect(steps).toBeLessThanOrEqual(MAX_STEPS);
      if (!isFinished) expect(suggestion).toBeUndefined();
    }
    // Each response has its own steps, so the other ones and their order make no difference.
    const alone = createMatcher(listOf(hardListOf(stored)));
    const companions = Array.from({ length: 10 }, (_, at) => sent(50 + 7 * 10 + at));
    expect(alone({ own: sent(7), companions: companions.reverse() })).toEqual(results[7]);
  });

  test('do not suffice for some names, which then have no suggestion', () => {
    const [stored, sent] = CASES['twelve words that begin in the same way'] ?? [];
    if (!stored || !sent) throw new Error('The case is missing');
    const list = [...hardListOf(stored), 'Anna Weber', 'Beat Roth', 'Beat Roth + Cem'];
    const match = createMatcher(listOf(list));
    const many = Array.from({ length: 10 }, (_, n) => sent(n));
    expect(match({ own: sent(1), companions: many }).isFinished).toBe(false);
    // The own name may belong elsewhere, so the one of a companion does not decide.
    const hard = sent(1);
    const others = [...many.slice(2), 'Anna Weber'];
    expect(match({ own: hard, companions: others })).toMatchObject({ isFinished: false });
    expect(match({ own: hard, companions: others }).suggestion).toBeUndefined();
    expect(match({ own: 'Anna', companions: many }).suggestion).toBeUndefined();
    // The full name of whoever responds needs few steps, and nothing weaker counts beside it.
    expect(said(match({ own: 'Anna Weber', companions: many }).suggestion)).toBe('certain 50');
    // A choice is not narrowed down by a part of the names.
    const choice = match({ own: 'Beat Roth', companions: [...many, 'Cem'] }).suggestion;
    expect(said(choice)).toBe('several 51 52');
    expect(said(match({ own: 'Beat Roth', companions: ['Cem'] }).suggestion)).toBe('likely 52');
  });

  test('have to suffice for every full name, also when the own one is certain', () => {
    const [stored, sent] = CASES['twelve words with two spellings'] ?? [];
    if (!stored || !sent) throw new Error('The case is missing');
    const match = createMatcher(listOf([...hardListOf(stored), 'Anna Weber']));
    expect(said(match({ own: 'Anna Weber', companions: [] }).suggestion)).toBe('certain 50');
    // One of these could be the full name of somebody in another household.
    const companions = Array.from({ length: 10 }, (_, n) => sent(n));
    expect(match({ own: 'Anna Weber', companions })).toEqual({
      ...{ steps: MAX_STEPS, isFinished: false }
    });
  });

  test('are the same for names that another response had before', () => {
    const match = createMatcher(listOf(['Anna Müller', 'Beat Müller + Cem Müller', 'Dora Roth']));
    const names = { own: 'Müller', companions: ['Anna Müller', 'Roth'] };
    const first = match(names);
    expect(first.steps).toBeGreaterThan(0);
    expect(match(names)).toEqual(first);
  });

  const FIRST =
    `Anna Beat Cem Dora Emil Fay Gil Hanna Ida Jan Käthi Lea Mia Nina Ole Paul Rosa Sam Tom Ueli
    Vera Willi Xenia Yves Zoë Anja Bruno Carla Dario Eva Fritz Gina Hugo Ines Jörg Karin Lukas Marie
    Noah Olivia Peter Rahel Simon Tina Urs Viktor Andrin Björn Céline Daniel`.split(/\s+/);
  const LAST = 'Müller Meier Schmid Keller Weber Huber Schneider Meyer Steiner Fischer'.split(' ');
  const pick = (from: string[], n: number) => from[Math.floor(n) % from.length] ?? '';
  test.each<[string, (n: number) => string]>([
    ['ten family names', (n) => `${pick(FIRST, n)} ${pick(LAST, n / 50)}`],
    ['one family name', (n) => `${pick(FIRST, n)}${pick(['', 'a', 'o'], n / 50)} Müller`],
    // Nobody has such a list, and it still leaves a quarter.
    [
      'one family name and two first names for everybody',
      (n) => `${pick(FIRST, n)} ${pick(FIRST, n / 50 + 7)} Müller`
    ],
    ['double family names', (n) => `${pick(FIRST, n)} ${pick(LAST, n / 7)}-${pick(LAST, n / 50)}`]
  ])('are always enough for usual lists with %s', (what, name) => {
    const list = Array.from({ length: 200 }, (_, index) => ({
      id: String(index),
      people: Array.from({ length: index < 100 ? 3 : 2 }, (_, n) => ({
        name: name(index < 100 ? index * 3 + n : 300 + (index - 100) * 2 + n)
      }))
    }));
    expect(list.flatMap(({ people }) => people)).toHaveLength(500);
    const match = createMatcher(list);
    let most = 0;
    for (let index = 0; index < 500; index++) {
      for (const shorten of [
        (text: string) => text,
        (text: string) => text.split(' ')[0] ?? '',
        (text: string) => text.replace(/(\S+ \S).*/, '$1.'),
        (text: string) => text.split(' ').at(-1) ?? ''
      ]) {
        const companions = Array.from({ length: 10 }, (_, n) => shorten(name(index * 11 + n + 1)));
        const { isFinished, steps } = match({ own: shorten(name(index * 11)), companions });
        expect(isFinished).toBe(true);
        most = Math.max(most, steps);
      }
    }
    // The reserve is for lists that nobody has thought of.
    const isUnusual = what.endsWith('everybody');
    expect(most).toBeLessThan(isUnusual ? (MAX_STEPS * 3) / 4 : MAX_STEPS / 2);
  });
});

describe('500 responses and 200 households', () => {
  const people = Array.from({ length: 500 }, (_, index) => index);
  /** Different words of two letters, as many as a name can have. */
  const word = (index: number) =>
    String.fromCharCode(97 + (index % 26), 97 + (Math.floor(index / 26) % 26));
  const CASES: Record<string, (index: number, from: number) => string> = {
    'one family name': (index, from) => `Müller ${word(index)}${word(from)}x`,
    'the longest names': (index, from) => `${'🎉ä'.repeat(38)} ${word(index + from)}`,
    'as many words as possible': (index, from) =>
      `müller ${Array.from({ length: 11 }, (_, n) => `${word(index * 11 + n + from)}.`).join(' ')}`,
    'beginnings only': (index, from) =>
      `müller ${Array.from({ length: 11 }, (_, n) => 'abcdefghijk'[(index + n + from) % 11]).join(' ')}`
  };
  test.each(Object.entries(CASES))('are compared in time with %s', (_, nameOf) => {
    const households = Array.from({ length: 200 }, (_, id) => ({
      id: String(id),
      people: people.filter((index) => index % 200 === id).map((n) => ({ name: nameOf(n, 0) }))
    }));
    // The computer may be busy, so the fastest of a few rounds counts.
    let fastest = Infinity;
    for (let round = 0; round < 3; round++) {
      const start = performance.now();
      const match = createMatcher(households);
      for (const index of people) {
        match({
          own: nameOf(index, 7),
          companions: Array.from({ length: 10 }, (_, n) => nameOf(index + 500 * (n + 1), 7))
        });
      }
      fastest = Math.min(fastest, performance.now() - start);
    }
    expect(fastest).toBeLessThan(400);
  });
});
