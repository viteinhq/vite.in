import { describe, expect, test } from 'vitest';
import { createMatcher, type Suggestion } from './matching.ts';

// Package 2.2: which household a response probably belongs to.

/** Each text is a household, with a plus sign between its people. Its place is its ID. */
const listOf = (texts: string[]) =>
  texts.map((text, index) => ({
    id: String(index),
    people: text.split(' + ').map((name) => ({ name }))
  }));
const suggest = (list: string[], own: string, ...companions: string[]) =>
  createMatcher(listOf(list))({ own, companions });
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
