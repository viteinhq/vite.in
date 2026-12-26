import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createPlaces, sendInPieces } from './downloads.ts';

const LIMITS = { stalled: 1_000, whole: 10_000 };
const PIECE = new Uint8Array([1, 2, 3]);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** Sends `count` pieces, and counts what has happened. */
function send(count: number, next = () => Promise.resolve(PIECE)) {
  const seen = { made: 0, ended: 0, reasons: [] as string[] };
  const stream = sendInPieces(
    () => {
      if (seen.made === count) return Promise.resolve(undefined);
      seen.made++;
      return next();
    },
    { ...LIMITS, onEnd: () => seen.ended++, giveUp: (reason) => seen.reasons.push(reason) }
  );
  return { seen, reader: stream.getReader() };
}

test('places are limited for each event and for all together, and come back once', () => {
  const take = createPlaces({ all: 3, each: 2 });
  const first = take('one');
  expect(first).toBeDefined();
  expect(take('one')).toBeDefined();
  expect(take('one')).toBeUndefined();
  expect(take('two')).toBeDefined();
  expect(take('three')).toBeUndefined();
  first?.();
  first?.();
  expect(take('three')).toBeDefined();
  expect(take('two')).toBeUndefined();
});

test('a piece is only made when the one before is taken, and the end is reported once', async () => {
  const { seen, reader } = send(2);
  await vi.advanceTimersByTimeAsync(100);
  expect(seen.made).toBe(0);
  expect((await reader.read()).value).toEqual(PIECE);
  await vi.advanceTimersByTimeAsync(100);
  expect(seen).toEqual({ made: 1, ended: 0, reasons: [] });
  await reader.read();
  expect((await reader.read()).done).toBe(true);
  await reader.cancel();
  await vi.advanceTimersByTimeAsync(LIMITS.whole * 2);
  expect(seen).toEqual({ made: 2, ended: 1, reasons: [] });
});

test('a receiver who takes nothing for too long is disconnected, also at the start', async () => {
  for (const reads of [0, 1]) {
    const { seen, reader } = send(5);
    for (let index = 0; index < reads; index++) await reader.read();
    await vi.advanceTimersByTimeAsync(LIMITS.stalled - 1);
    expect(seen.ended).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(seen).toEqual({ made: reads, ended: 1, reasons: ['stalled'] });
    await expect(reader.read()).rejects.toThrow();
  }
});

test('a receiver who only takes a little now and then is disconnected in the end', async () => {
  const { seen, reader } = send(1_000);
  const readAll = async () => {
    for (;;) {
      await reader.read();
      await vi.advanceTimersByTimeAsync(LIMITS.stalled - 1);
    }
  };
  await expect(readAll()).rejects.toThrow();
  expect(seen).toMatchObject({ ended: 1, reasons: ['whole'] });
  expect(seen.made).toBeLessThan(12);
});

test('nothing more is made after the receiver has gone or a piece has failed', async () => {
  const gone = send(5);
  await gone.reader.read();
  await gone.reader.cancel();
  await vi.advanceTimersByTimeAsync(LIMITS.whole);
  expect(gone.seen).toEqual({ made: 1, ended: 1, reasons: [] });

  const failed = send(5, () => Promise.reject(new Error('failed')));
  await expect(failed.reader.read()).rejects.toThrow('failed');
  await vi.advanceTimersByTimeAsync(LIMITS.whole);
  expect(failed.seen).toEqual({ made: 1, ended: 1, reasons: [] });
});
