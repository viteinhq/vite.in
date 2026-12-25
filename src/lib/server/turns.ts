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
