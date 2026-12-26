/** Frees a place. Calling it again does nothing. */
export type Leave = () => void;

/**
 * Lets only a few things happen at the same time. Whoever comes when all places are taken waits in
 * a row, but not longer than `patience` milliseconds.
 */
export function createPlaces(count: number, patience: number) {
  let free = count;
  const row = new Set<() => void>();

  const take = (): Leave => {
    free--;
    let left = false;
    return () => {
      if (left) return;
      left = true;
      free++;
      const [first] = row;
      first?.();
    };
  };

  return {
    /** Undefined when no place became free in time, or when the visitor has gone. */
    async enter(signal: AbortSignal): Promise<Leave | undefined> {
      if (signal.aborted) return undefined;
      if (free > 0) return take();
      return new Promise((resolve) => {
        // Leaves the row at once. So a place that becomes free never goes to somebody who has gone.
        const settle = () => {
          row.delete(next);
          clearTimeout(timer);
          signal.removeEventListener('abort', giveUp);
        };
        const next = () => {
          settle();
          resolve(take());
        };
        const giveUp = () => {
          settle();
          resolve(undefined);
        };
        row.add(next);
        const timer = setTimeout(giveUp, patience);
        signal.addEventListener('abort', giveUp);
      });
    }
  };
}
