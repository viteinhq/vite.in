import { expect, test } from 'vitest';
import { dateState, eventState, readDateState, readEventState } from './event-state.ts';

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

test('an event that has changed back is in another state than at first', () => {
  const values = {
    ...{ title: 'Party', hostName: 'Ada', description: null, locale: 'en-GB' },
    ...{ startsAt: new Date(0), endsAt: null, timezone: 'UTC', locationName: null, address: null },
    ...{ maxCompanions: 0, detailsChangedAt: null }
  };
  expect(eventState({ ...values })).toBe(eventState(values));
  expect(eventState({ ...values, detailsChangedAt: new Date(1) })).not.toBe(eventState(values));
});

test('what is missing or invalid belongs to no state', () => {
  expect(readDateState(form({}))).toBe('');
  for (const value of ['', 'x', 'x'.repeat(23), `${'x'.repeat(21)} `, '"'.repeat(22)]) {
    expect(readDateState(form({ date_state: value }))).toBe('');
  }
});
