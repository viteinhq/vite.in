import { expect, test } from 'vitest';
import { dateState, readDateState, readEventState } from './event-state.ts';

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

test('a state survives a form', () => {
  const state = dateState({ startsAt: new Date(0), rescheduledAt: null, reinstatedAt: null });
  expect(readDateState(form({ date_state: state }))).toBe(state);
  expect(readEventState(form({ event_state: state }))).toBe(state);
});

test('what is missing or invalid belongs to no state', () => {
  expect(readDateState(form({}))).toBe('');
  for (const value of ['', 'x', 'x'.repeat(23), `${'x'.repeat(21)} `, '"'.repeat(22)]) {
    expect(readDateState(form({ date_state: value }))).toBe('');
  }
});
