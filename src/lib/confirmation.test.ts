import { expect, test } from 'vitest';
import { isUnconfirmed, lastChange } from './confirmation.ts';

const [first, second, third] = [1, 2, 3].map((second) => new Date(second * 1000)) as [
  Date,
  Date,
  Date
];

test('the later change decides what guests are asked', () => {
  const nothing = { rescheduledAt: null, reinstatedAt: null };
  expect(lastChange(nothing)).toBeUndefined();
  expect(lastChange({ ...nothing, rescheduledAt: first })?.reason).toBe('moved');
  expect(lastChange({ ...nothing, reinstatedAt: first })?.reason).toBe('reinstated');
  expect(lastChange({ rescheduledAt: first, reinstatedAt: second })?.reason).toBe('reinstated');
  expect(lastChange({ rescheduledAt: second, reinstatedAt: first })?.reason).toBe('moved');
});

test('only a confirmation after both changes counts, and never for a guest who declines', () => {
  const changes = { rescheduledAt: second, reinstatedAt: first };
  for (const status of ['yes', 'maybe'] as const) {
    expect(isUnconfirmed({ status, confirmedAt: first }, changes)).toBe(true);
    expect(isUnconfirmed({ status, confirmedAt: second }, changes)).toBe(true);
    expect(isUnconfirmed({ status, confirmedAt: third }, changes)).toBe(false);
  }
  expect(isUnconfirmed({ status: 'no', confirmedAt: first }, changes)).toBe(false);
});
