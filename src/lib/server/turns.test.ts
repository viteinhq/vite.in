import { describe, expect, test } from 'vitest';
import { takeStepsInTurn, takeTurns } from './turns.ts';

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

describe('work in steps', () => {
  /** Runs works of several steps, and returns in which order the steps ran. */
  const run = async (...works: [owner: string, name: string, steps: number][]) => {
    const inSteps = takeStepsInTurn();
    const seen: string[] = [];
    await Promise.all(
      works.map(([owner, name, steps]) =>
        inSteps(owner, async (step) => {
          for (let index = 0; index < steps; index++) await step(() => seen.push(name));
        })
      )
    );
    return seen.join('');
  };

  test('alternates between owners, and runs one after the other for the same one', async () => {
    expect(await run(['one', 'a', 3], ['one', 'b', 3], ['two', 'x', 3])).toBe('axaxaxbbb');
    expect(await run(['one', 'a', 2], ['two', 'x', 1], ['three', 'y', 2])).toBe('axyay');
  });

  test('leaves room for everything else before each step, however much of it waits', async () => {
    const inSteps = takeStepsInTurn();
    let steps = 0;
    const work = (owner: string) =>
      inSteps(owner, async (step) => {
        for (let index = 0; index < 3; index++) await step(() => steps++);
      });
    const all = Promise.all(['one', 'two', 'three', 'four'].map(work));
    const seen: number[] = [];
    while (steps < 12) {
      await new Promise((resolve) => setImmediate(resolve));
      seen.push(steps);
    }
    await all;
    const atOnce = seen.map((count, index) => count - (seen[index - 1] ?? 0));
    expect(Math.max(...atOnce)).toBe(1);
  });

  test('goes on after an error, which only its own caller gets', async () => {
    const inSteps = takeStepsInTurn();
    const fail = () => {
      throw new Error('one');
    };
    const all = await Promise.allSettled([
      inSteps('one', (step) => step(fail)),
      inSteps('one', (step) => step(() => 2)),
      inSteps('two', (step) => step(() => 3))
    ]);
    expect(all.map(({ status }) => status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
    expect(await inSteps('one', (step) => step(() => 4))).toBe(4);
  });
});
