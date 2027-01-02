import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { copyHostedEvent } from './copy-event.ts';
import { copyEvent, findCopy, findPictureKey } from './db/copies.ts';
import { dropFiles } from './db/pictures.ts';
import { PATIENCE } from './own-process.ts';
import { copyFiles } from './picture-files.ts';
import { newToken } from './token.ts';

// How many pictures are copied at the same time. `tests/db/copies.test.ts` uses real ones.

vi.mock('./config.ts', () => ({ readConfig: () => ({ dataDir: '/nowhere' }) }));
vi.mock('./db/client.ts', () => ({ getDatabase: () => ({}) }));
vi.mock('./db/copies.ts');
vi.mock('./db/pictures.ts');
vi.mock('./jobs.ts');
vi.mock(import('./picture-files.ts'), async (load) => ({
  ...(await load()),
  folderProblem: vi.fn<() => Promise<undefined>>(),
  copyFiles: vi.fn<typeof copyFiles>()
}));

const PLACES = 4;
const right = { publicId: 'event', token: newToken(), retentionDays: 30 };
/** Ends the transactions that have begun, in their order. */
let transactions: PromiseWithResolvers<Awaited<ReturnType<typeof copyEvent>>>[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  transactions = [];
  vi.mocked(findPictureKey).mockResolvedValue('0'.repeat(32));
  vi.mocked(dropFiles).mockResolvedValue();
  vi.mocked(copyEvent).mockImplementation(() => {
    const transaction = Promise.withResolvers<Awaited<ReturnType<typeof copyEvent>>>();
    transactions.push(transaction);
    return transaction.promise;
  });
});
afterEach(() => void vi.useRealTimers());

const settle = () => vi.advanceTimersByTimeAsync(0);
const copy = () =>
  copyHostedEvent('id', right, { token: newToken(), startsAt: new Date(), withGuests: false });
/** Takes all places, until the transactions end. */
const fill = async () => {
  const copies = Array.from({ length: PLACES }, copy);
  await settle();
  expect(transactions).toHaveLength(PLACES);
  return copies;
};
const end = async (copies: Promise<unknown>[]) => {
  for (const { resolve } of transactions) resolve({ usesFiles: true });
  await Promise.all(copies);
};

test('four pictures are copied at once, and the next one follows when a transaction ends', async () => {
  const copies = await fill();
  copies.push(copy());
  await vi.advanceTimersByTimeAsync(PATIENCE - 1);
  expect(copyFiles).toHaveBeenCalledTimes(PLACES);
  transactions[0]?.resolve({ usesFiles: true });
  await settle();
  expect(copyFiles).toHaveBeenCalledTimes(PLACES + 1);
  await end(copies);
});

test('without a place in time, the copy is created without the picture', async () => {
  const copies = await fill();
  const late = copy();
  await vi.advanceTimersByTimeAsync(PATIENCE);
  expect(copyFiles).toHaveBeenCalledTimes(PLACES);
  expect(vi.mocked(copyEvent).mock.lastCall?.[3]).toEqual({
    ...{ of: undefined, files: undefined, canRetry: false }
  });
  transactions.at(-1)?.resolve({ usesFiles: false });
  expect(await late).toBe('created');
  // It has written nothing, so there is nothing to delete.
  expect(dropFiles).not.toHaveBeenCalled();
  await end(copies);
});

test('a form whose copy exists after the wait writes nothing', async () => {
  const copies = await fill();
  const again = copy();
  await settle();
  vi.mocked(findCopy).mockResolvedValue({} as Awaited<ReturnType<typeof findCopy>>);
  transactions[0]?.resolve({ usesFiles: true });
  expect(await again).toBe('taken');
  expect(copyFiles).toHaveBeenCalledTimes(PLACES);
  expect(copyEvent).toHaveBeenCalledTimes(PLACES);
  vi.mocked(findCopy).mockResolvedValue(undefined);
  await end(copies);
});

test('an event without a picture needs no place', async () => {
  const copies = await fill();
  vi.mocked(findPictureKey).mockResolvedValue(undefined);
  copies.push(copy());
  await settle();
  expect(transactions).toHaveLength(PLACES + 1);
  await end(copies);
});

test('a picture that is new since the beginning is copied, too', async () => {
  vi.mocked(findPictureKey).mockResolvedValueOnce(undefined);
  const created = copy();
  await settle();
  expect(copyFiles).not.toHaveBeenCalled();
  transactions[0]?.resolve('replaced');
  await settle();
  expect(copyFiles).toHaveBeenCalledTimes(1);
  transactions[1]?.resolve({ usesFiles: true });
  expect(await created).toBe('created');
});

test.each(['taken', 'closed', undefined, 'error', 'gone'] as const)(
  'the place is free again after: %s',
  async (result) => {
    if (result === 'gone') vi.mocked(copyFiles).mockResolvedValue('gone');
    for (let round = 0; round < 2; round++) {
      transactions = [];
      const copies = await fill();
      const all = Promise.allSettled(copies);
      for (const { resolve, reject } of transactions) {
        if (result === 'error') reject(new Error('The database is gone'));
        else resolve(result === 'gone' ? { usesFiles: false } : result);
      }
      await all;
    }
    // Everything that was written and is not used goes at once.
    expect(dropFiles).toHaveBeenCalledTimes(2 * PLACES);
  }
);
