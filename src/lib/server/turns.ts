import { setImmediate } from 'node:timers/promises';

/**
 * Runs heavy work one after the other. So however much of it arrives at once, it needs one
 * connection to the database, and the other requests get their turn in between.
 */
export function takeTurns() {
  let last: Promise<unknown> = Promise.resolve();
  return <Result>(work: () => Promise<Result>): Promise<Result> => {
    const next = last.then(work);
    // The next one also starts after an error. Whoever has asked for the work gets it.
    last = next.catch(() => undefined);
    return next;
  };
}

/** Runs a part of some work, once it is its turn. */
export type Step = <Result>(act: () => Result) => Promise<Result>;

/**
 * Divides work for the processor into steps, and runs one of them at a time. Before each one,
 * everything else has its turn, such as other requests.
 *
 * Owners alternate with each step. Work for the same owner runs one after the other. So however
 * much one of them asks for, it counts as a single one for the others. Only what happens in steps
 * may take long, and it must wait for nothing else, such as the database.
 */
export function takeStepsInTurn() {
  const inTurn = takeTurns();
  const step: Step = (act) =>
    inTurn(async () => {
      await setImmediate();
      return act();
    });
  const rows = new Map<string, { inRow: ReturnType<typeof takeTurns>; waiting: number }>();
  return async <Result>(owner: string, work: (step: Step) => Promise<Result>): Promise<Result> => {
    const row = rows.get(owner) ?? { inRow: takeTurns(), waiting: 0 };
    rows.set(owner, row);
    row.waiting++;
    try {
      return await row.inRow(() => work(step));
    } finally {
      if (--row.waiting === 0) rows.delete(owner);
    }
  };
}
