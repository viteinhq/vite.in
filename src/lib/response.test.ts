import { expect, test } from 'vitest';
import { companionLimit, countPeople, statusChoices } from '#lib/response.ts';

const response = (
  status: 'yes' | 'maybe' | 'no',
  isChild = false,
  companionAdults = 0,
  companionChildren = 0
) => ({ status, isChild, companionAdults, companionChildren });

test('counts nobody without responses', () => {
  const nobody = { adults: 0, children: 0 };
  expect(countPeople([])).toEqual({ yes: nobody, maybe: nobody, no: 0 });
});

test('counts guests and companions, adults and children, yes and maybe', () => {
  expect(
    countPeople([
      response('yes'),
      response('yes', true),
      response('yes', false, 1, 2),
      response('maybe', true, 2, 0),
      response('maybe', false, 0, 1),
      response('no'),
      response('no', true)
    ])
  ).toEqual({
    yes: { adults: 3, children: 3 },
    maybe: { adults: 3, children: 2 },
    no: 2
  });
});

const RULES = { maxCompanions: 2, allowMaybe: true, paused: false };
const stored = (status: 'yes' | 'no' | 'maybe', companionAdults = 0) => ({
  ...{ status, companionAdults, companionChildren: 0 }
});

test.each([
  // What the host has set, what the guest has already answered, and what is possible.
  [{}, undefined, ['yes', 'maybe', 'no']],
  [{ allowMaybe: false }, undefined, ['yes', 'no']],
  [{ allowMaybe: false }, stored('yes'), ['yes', 'no']],
  [{ allowMaybe: false }, stored('maybe'), ['yes', 'maybe', 'no']],
  [{ paused: true }, undefined, []],
  [{ paused: true }, stored('yes'), ['yes', 'no']],
  [{ paused: true }, stored('maybe'), ['maybe', 'no']],
  [{ paused: true, allowMaybe: false }, stored('maybe'), ['maybe', 'no']],
  [{ paused: true }, stored('no'), ['no']]
])('with %j, a guest with %j can choose %j', (rules, before, choices) => {
  expect(statusChoices({ ...RULES, ...rules }, before).toSorted()).toEqual(choices.toSorted());
});

test('a guest can keep companions above a lower limit, but bring no more', () => {
  expect(companionLimit(RULES)).toBe(2);
  expect(companionLimit(RULES, stored('yes', 1))).toBe(2);
  expect(companionLimit(RULES, stored('yes', 5))).toBe(5);
  expect(companionLimit({ ...RULES, paused: true }, stored('yes', 1))).toBe(1);
  expect(companionLimit({ ...RULES, paused: true }, stored('yes', 5))).toBe(5);
});
