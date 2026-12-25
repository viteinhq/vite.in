import { expect, test } from 'vitest';
import { takeTurns } from './turns.ts';

test('work runs one after the other, also after an error', async () => {
  const inTurn = takeTurns();
  let running = 0;
  const seen: number[] = [];
  const work = (result: number) => async () => {
    seen.push(++running);
    await new Promise((resolve) => setTimeout(resolve, 1));
    running--;
    if (result === 2) throw new Error('two');
    return result;
  };
  const all = await Promise.allSettled([1, 2, 3].map((number) => inTurn(work(number))));
  expect(seen).toEqual([1, 1, 1]);
  expect(all.map(({ status }) => status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  expect(await inTurn(work(4))).toBe(4);
});
