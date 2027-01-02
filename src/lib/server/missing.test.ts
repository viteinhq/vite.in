import { describe, expect, test } from 'vitest';
import { createMatcher, type Suggestion } from './matching.ts';
import { sortOut, type Answer } from './missing.ts';

// Who is still missing, and for how many people the host has to plan. The suggestions are real ones.

/** Households as `Tom + Lea`. Their ID is the first name in lower case, or as given. */
const list = (...lines: (string | [id: string, line: string])[]) =>
  lines.map((it) => {
    const [id, line] = typeof it === 'string' ? [it.split(/\W/)[0]?.toLowerCase() ?? '', it] : it;
    return { id, people: line.split(' + ').map((name) => ({ name })) };
  });
let count = 0;
const answer = (guestName: string, values: Partial<Answer> = {}): Answer => ({
  ...{ id: `${guestName} ${++count}`, guestName, status: 'yes', isChild: false },
  ...{ companionAdults: 0, companionChildren: 0, unconfirmed: false, addedByHost: false },
  householdId: null,
  ...values
});
function look(households: ReturnType<typeof list>, answers: Answer[], silenceIsNo = false) {
  const match = createMatcher(households);
  const suggestions = new Map<string, Suggestion>();
  for (const { id, guestName, householdId } of answers) {
    const { suggestion } = match({ own: guestName, companions: [] });
    if (!householdId && suggestion) suggestions.set(id, suggestion);
  }
  const { groups, loose, sure, most } = sortOut({ households, answers, suggestions }, silenceIsNo);
  const ids = (entries: { household: { id: string }; isOneOfSeveral: boolean }[]) =>
    entries.map((it) => it.household.id + (it.isOneOfSeveral ? ' ?' : ''));
  return {
    ...{ sure, most, open: ids(groups.open), probable: ids(groups.probable) },
    ...{ maybe: ids(groups.maybe), unconfirmed: ids(groups.unconfirmed) },
    loose: [...loose.unconfirmed, ...loose.maybe].map(({ guestName }) => guestName)
  };
}
/** The same numbers from 0 to 1 in every run (mulberry32). */
function randomFrom(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d_2b_79_f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
const NOTHING = { open: [], probable: [], maybe: [], unconfirmed: [], loose: [] };

describe('every household', () => {
  test('is in one group at most, and the numbers fit', () => {
    const households = list(
      ...['Ada Muster + Ben Muster', 'Cem Kaya', 'Dora Roth + Emil Roth', 'Fritz Gast', 'Gino Ott'],
      ...['Hanna Graf + Ida Graf + Jan Graf', 'Kim Vogt']
    );
    const answers = [
      answer('Ada', { householdId: 'ada', companionAdults: 1 }),
      answer('Cem Kaya'),
      answer('Dora', { householdId: 'dora', status: 'maybe', companionAdults: 1 }),
      answer('Fritz', { householdId: 'fritz', unconfirmed: true }),
      answer('Gino', { householdId: 'gino', status: 'no' }),
      // On nobody's list, with every answer.
      answer('Onkel Otto', { companionChildren: 2 }),
      answer('Tante Uschi', { status: 'maybe' }),
      answer('Vetter Leo', { unconfirmed: true })
    ];
    const groups = {
      ...{ open: ['hanna', 'kim'], probable: ['cem'], maybe: ['dora'], unconfirmed: ['fritz'] },
      loose: ['Vetter Leo', 'Tante Uschi']
    };
    // Ada and Ben, Cem, and Otto with two. Then Dora with one, Fritz, Uschi, Leo, and four open ones.
    expect(look(households, answers)).toEqual({ ...groups, sure: 6, most: 6 + 5 + 4 });
    // Silence counts as no. Everybody stays visible.
    expect(look(households, answers, true)).toEqual({ ...groups, sure: 6, most: 6 + 5 });
  });

  test('with several responses is first unconfirmed, and then undecided', () => {
    const of = (...values: Partial<Answer>[]) =>
      look(
        list('Ada Muster'),
        values.map((it) => answer('Ada', { householdId: 'ada', ...it }))
      );
    expect(of({}, { status: 'maybe' })).toEqual({ ...NOTHING, maybe: ['ada'], sure: 1, most: 2 });
    expect(of({ status: 'maybe' }, {}, { unconfirmed: true })).toMatchObject({
      ...{ maybe: [], unconfirmed: ['ada'], sure: 1, most: 3 }
    });
    // Counts once, although both are true.
    expect(of({ status: 'maybe', unconfirmed: true })).toMatchObject({
      ...{ maybe: [], unconfirmed: ['ada'], sure: 0, most: 1 }
    });
    expect(of({ status: 'no' }, {})).toEqual({ ...NOTHING, sure: 1, most: 1 });
    expect(of({ status: 'no' }, { status: 'no' })).toEqual({ ...NOTHING, sure: 0, most: 0 });
  });

  test.each(['yes', 'maybe', 'no'] as const)(
    'that has probably responded is never open: %s',
    (status) => {
      for (const name of ['anna mueller', 'Anna M.', 'Anna']) {
        const seen = look(list('Anna Müller', 'Ben Roth'), [answer(name, { status })]);
        expect(seen).toMatchObject({ open: ['ben'], probable: ['anna'] });
      }
    }
  );

  test('without a list, only responses are left', () => {
    const answers = [answer('Ada', { status: 'maybe' }), answer('Ben')];
    expect(look([], answers)).toEqual({ ...NOTHING, loose: ['Ada'], sure: 1, most: 2 });
    expect(look([], [])).toEqual({ ...NOTHING, sure: 0, most: 0 });
  });
});

describe('a response that fits to several households', () => {
  const TWO = list(['one', 'Anna Müller'], ['two', 'Anna Roth + Beat Roth + Cleo Roth']);

  test('leaves out the smallest of them, and all carry the hint', () => {
    const seen = look(TWO, [answer('Anna')]);
    expect(seen).toEqual({ ...NOTHING, probable: ['one ?', 'two ?'], sure: 1, most: 1 + 3 });
    // The rest counts as no. The hint stays.
    expect(look(TWO, [answer('Anna')], true)).toEqual({ ...seen, most: 1 });
  });

  test('two that fit to the same households leave out the same one', () => {
    expect(look(TWO, [answer('Anna'), answer('Anna')])).toMatchObject({ sure: 2, most: 2 + 3 });
  });

  test('of different names leave out one each', () => {
    const households = list(
      ...([...TWO, ['three', 'Cem Kaya + Dora'], ['four', 'Cem Ott']].map((it) =>
        Array.isArray(it) ? it : [it.id, it.people.map(({ name }) => name).join(' + ')]
      ) as [string, string][])
    );
    const seen = look(households, [answer('Anna'), answer('Cem', { status: 'no' })]);
    expect(seen).toMatchObject({ sure: 1, most: 1 + 3 + 2, open: [] });
    expect(seen.probable).toEqual(['one ?', 'two ?', 'three ?', 'four ?']);
  });

  test('leaves out nobody else when one of them is settled already', () => {
    // By a response of its own.
    expect(look(TWO, [answer('Anna'), answer('A.', { householdId: 'one' })])).toEqual({
      ...{ ...NOTHING, probable: ['two ?'], sure: 2, most: 2 + 3 }
    });
    // Or by a suggestion that leads to it alone. Then it carries no hint.
    expect(look(TWO, [answer('Anna'), answer('Anna Müller')])).toEqual({
      ...{ ...NOTHING, probable: ['one', 'two ?'], sure: 2, most: 2 + 3 }
    });
    // Also when the smaller one is left. The response may belong to the settled one.
    expect(look(TWO, [answer('Anna'), answer('B.', { householdId: 'two' })])).toEqual({
      ...{ ...NOTHING, probable: ['one ?'], sure: 2, most: 2 + 1 }
    });
  });

  test('leaves out none when it may belong to the same household as another response', () => {
    const households = list(
      ['one', 'Anna Müller'],
      ['two', 'Anna Keller + Beat Keller'],
      ['three', 'Beat Roth + Cleo Roth + Dora Roth']
    );
    // Both may be from Keller. Then nothing has arrived from Müller and Roth.
    const both = [answer('Anna'), answer('Beat')];
    for (const answers of [both, both.toReversed()]) {
      expect(look(households, answers)).toMatchObject({ sure: 2, most: 2 + 1 + 3 });
    }
  });

  test('never makes the number smaller than what is possible', () => {
    const random = randomFrom(20_270_101);
    const below = (end: number) => Math.floor(random() * end);
    let closer = 0;
    for (let round = 0; round < 3000; round++) {
      const households = Array.from({ length: 2 + below(5) }, (_, index) => ({
        id: `h${index}`,
        people: Array.from({ length: 1 + below(4) })
      }));
      const ids = households.map(({ id }) => id);
      const answers: Answer[] = [];
      const suggestions = new Map<string, Suggestion>();
      const settled = new Set<string>();
      // Some are settled, by a response of their own or by a suggestion that leads to them alone.
      for (const id of ids.filter(() => below(5) === 0)) {
        const own = answer('Own', { status: 'no', householdId: below(2) === 0 ? id : null });
        answers.push(own);
        settled.add(id);
        if (!own.householdId) suggestions.set(own.id, { level: 'likely', households: [id] });
      }
      const choices: string[][] = [];
      for (let index = below(5); index > 0; index--) {
        const fitting = ids.filter(() => below(2) === 0);
        if (fitting.length < 2) continue;
        const unclear = answer('Unclear', { status: 'no' });
        answers.push(unclear);
        suggestions.set(unclear.id, { level: 'several', households: fitting });
        choices.push(fitting);
      }
      const silent = (answered: Set<string>) =>
        households.reduce((sum, { id, people }) => sum + (answered.has(id) ? 0 : people.length), 0);
      /** Every way in which the responses can belong to the households. */
      const largest = (index: number, answered: Set<string>): number => {
        const choice = choices[index];
        if (!choice) return silent(answered);
        return Math.max(...choice.map((id) => largest(index + 1, new Set([...answered, id]))));
      };
      const { most } = sortOut({ households, answers, suggestions }, false);
      expect(most, `round ${round}`).toBeGreaterThanOrEqual(largest(0, settled));
      expect(most, `round ${round}`).toBeLessThanOrEqual(silent(settled));
      if (most < silent(settled)) closer++;
    }
    // So the comparison is not only about cases in which nothing is left out.
    expect(closer).toBeGreaterThan(1000);
  });
});
