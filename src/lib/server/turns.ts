/**
 * Runs heavy work one after the other. So many large files at once neither fill the memory nor keep
 * the other requests waiting, because these get their turn in between.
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
