import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import type { ResponseInput } from './db/responses.ts';
import { isCurrent, readState, stateOf } from './response-state.ts';

const [first, second] = [randomUUID(), randomUUID()];
const questions = [{ id: first }, { id: second }];
const RESPONSE: ResponseInput = {
  ...{ guestName: 'Mia', isChild: false, status: 'yes', note: 'Hi' },
  ...{ companionAdults: 2, companionChildren: 1, adultNames: ['Bob', 'Cem'], childNames: ['Lea'] },
  answers: { [first]: 'By train', [second]: 'yes' }
};

test.each<[string, Partial<ResponseInput>]>([
  ['name', { guestName: 'Mia ' }],
  ['age', { isChild: true }],
  ['status', { status: 'maybe' }],
  ['note', { note: null }],
  ['adults', { companionAdults: 3 }],
  ['children', { companionChildren: 0 }],
  ['names', { adultNames: ['Bob'] }],
  ['whose names', { adultNames: ['Bob'], childNames: ['Cem', 'Lea'] }],
  ['an answer', { answers: { [first]: 'By bus', [second]: 'yes' } }],
  ['a missing answer', { answers: { [first]: 'By train' } }],
  ['answers to other questions', { answers: { [first]: 'yes', [second]: 'By train' } }]
])('a state is outdated after a change: %s', (_, change) => {
  const state = stateOf(RESPONSE);
  expect(isCurrent(state, RESPONSE, questions)).toBe(true);
  expect(isCurrent(state, { ...RESPONSE, ...change }, questions)).toBe(false);
  expect(isCurrent(stateOf({ ...RESPONSE, ...change }), RESPONSE, questions)).toBe(false);
});

test('the order of names and answers does not matter, and neither do deleted questions', () => {
  const { answers, ...rest } = RESPONSE;
  const reversed = Object.fromEntries(Object.entries(answers).reverse());
  const same = { ...rest, answers: reversed, adultNames: ['Cem', 'Bob'] };
  expect(stateOf(same)).toBe(stateOf(RESPONSE));
  const left = { ...RESPONSE, answers: { [second]: 'yes' } };
  expect(isCurrent(stateOf(RESPONSE), left, [{ id: second }])).toBe(true);
  expect(isCurrent(stateOf(RESPONSE), left, questions)).toBe(false);
});

test('a state contains nothing that somebody has entered, and other texts are no state', () => {
  const state = stateOf(RESPONSE);
  for (const text of ['Mia', 'Bob', 'Hi', 'train']) expect(state).not.toContain(text);
  for (const other of ['', 'x', '.', `x${state}`, state.slice(1), 'x'.repeat(400)]) {
    expect(isCurrent(other, RESPONSE, questions)).toBe(false);
  }
  const form = new FormData();
  expect(readState(form)).toBeUndefined();
  form.set('state', '');
  expect(readState(form)).toBeUndefined();
  form.set('state', 'x'.repeat(10_000));
  expect(readState(form)).toHaveLength(400);
});
