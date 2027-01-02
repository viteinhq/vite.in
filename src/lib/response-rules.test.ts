import { expect, test } from 'vitest';
import { companionLimit, companionsAllowed, statusChoices } from './response-rules.ts';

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

// The rule of docs/specs/2.4 for responses over a personal link.
test.each([
  ['nobody of a list', 0, undefined, 0],
  ['nobody of a list', 3, undefined, 3],
  ['one person', 0, 1, 0],
  ['one person', 2, 1, 2],
  ['three people', 0, 3, 2],
  ['three people', 10, 3, 2],
  ['ten people', 0, 10, 9],
  ['a household without people', 2, 0, 2]
])('%s, with %i allowed: %s in the household, %i come along', (_, max, household, expected) => {
  expect(companionsAllowed(max, household)).toBe(expected);
});
