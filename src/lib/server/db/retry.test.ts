import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { isLockTimeout, patiently } from './retry.ts';

/** As drizzle passes on an error of Postgres. */
const failure = (code: string) =>
  new Error('Failed query', { cause: Object.assign(new Error('x'), { code }) });
const LOCKED = failure('55P03');

/** An action that takes some time, and then fails as often as asked. */
const failing = (times: number, error: Error, duration = 500) => {
  let left = times;
  return vi.fn(async () => {
    await new Promise((resolve) => setTimeout(resolve, duration));
    if (left-- > 0) throw error;
    return 'done';
  });
};
/** Runs it, and tells the result and how long it took. */
async function run(action: () => Promise<string>, patient = patiently()) {
  const start = Date.now();
  const done = patient(action).then(
    (result) => ({ result, took: Date.now() - start }),
    (error: unknown) => ({ result: error, took: Date.now() - start })
  );
  await vi.runAllTimersAsync();
  return done;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test('only an error about a lock is one, also inside of another', () => {
  expect(isLockTimeout(LOCKED)).toBe(true);
  expect(isLockTimeout(LOCKED.cause)).toBe(true);
  for (const other of [failure('57014'), failure('40P01'), failure('23505'), 'x', null]) {
    expect(isLockTimeout(other)).toBe(false);
  }
});

describe('an action', () => {
  test('that succeeds runs once', async () => {
    const action = failing(0, LOCKED);
    expect(await run(action)).toEqual({ result: 'done', took: 500 });
    expect(action).toHaveBeenCalledTimes(1);
  });

  test.each([1, 2])('that waits in vain %i times runs again after a pause', async (times) => {
    const action = failing(times, LOCKED);
    const { result, took } = await run(action);
    expect(result).toBe('done');
    expect(took).toBeGreaterThan(500 * (times + 1));
    expect(took).toBeLessThanOrEqual(2_000);
    expect(action).toHaveBeenCalledTimes(times + 1);
  });

  test('that never gets the lock ends within two seconds with its own error', async () => {
    const action = failing(Infinity, LOCKED);
    const { result, took } = await run(action);
    expect(result).toBe(LOCKED);
    expect(took).toBeLessThanOrEqual(2_000);
    expect(action).toHaveBeenCalledTimes(3);
  });

  test('that has already taken long does not run again', async () => {
    const action = failing(Infinity, LOCKED, 1_600);
    expect(await run(action)).toEqual({ result: LOCKED, took: 1_600 });
  });

  test.each(['57014', '40P01', '23505', ''])('with the error %j runs once', async (code) => {
    const error = failure(code);
    const action = failing(1, error);
    expect((await run(action)).result).toBe(error);
    expect(action).toHaveBeenCalledTimes(1);
  });
});

test('several actions share the time to wait', async () => {
  const patient = patiently();
  expect((await run(failing(2, LOCKED), patient)).result).toBe('done');
  const next = failing(1, LOCKED);
  expect((await run(next, patient)).result).toBe(LOCKED);
  expect(next).toHaveBeenCalledTimes(1);
});
