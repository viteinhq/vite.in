import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createPlaces } from './places.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const stays = () => new AbortController().signal;
/** What has happened to somebody who waits. */
const watch = (entered: Promise<unknown>) => {
  const state = { is: 'waiting' };
  void entered.then((leave) => (state.is = leave ? 'inside' : 'refused'));
  return state;
};
const settle = () => vi.advanceTimersByTimeAsync(0);

test('only so many are inside, the others follow in their order', async () => {
  const places = createPlaces(2, 1000);
  const [first] = [await places.enter(stays()), await places.enter(stays())];
  const third = places.enter(stays());
  const [thirdState, fourthState] = [watch(third), watch(places.enter(stays()))];
  await settle();
  expect([thirdState.is, fourthState.is]).toEqual(['waiting', 'waiting']);
  first?.();
  // Leaving twice frees one place.
  first?.();
  await settle();
  expect([thirdState.is, fourthState.is]).toEqual(['inside', 'waiting']);
  (await third)?.();
  await settle();
  expect(fourthState.is).toBe('inside');
});

test('whoever waits too long is refused, and takes no place later', async () => {
  const places = createPlaces(1, 1000);
  const leave = await places.enter(stays());
  const late = watch(places.enter(stays()));
  await vi.advanceTimersByTimeAsync(999);
  expect(late.is).toBe('waiting');
  await vi.advanceTimersByTimeAsync(1);
  expect(late.is).toBe('refused');
  leave?.();
  expect(await places.enter(stays())).toBeTypeOf('function');
});

test('a visitor who has gone takes no place, also not in the same moment', async () => {
  const places = createPlaces(1, 1000);
  expect(await places.enter(AbortSignal.abort())).toBeUndefined();
  const leave = await places.enter(stays());
  const gone = new AbortController();
  const [first, second] = [watch(places.enter(gone.signal)), watch(places.enter(stays()))];
  gone.abort();
  leave?.();
  await settle();
  expect([first.is, second.is]).toEqual(['refused', 'inside']);
  expect(vi.getTimerCount()).toBe(0);
});
