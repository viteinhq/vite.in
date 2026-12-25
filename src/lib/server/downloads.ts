// Sends large files so that they need little memory, whatever their receivers do.

/**
 * Counts who receives a file at the moment. `each` limits those with the same key, so that others
 * always find a place. Returns what gives the place back, or undefined when all are taken.
 */
export function createPlaces({ all, each }: { all: number; each: number }) {
  const taken = new Map<string, number>();
  let total = 0;
  return (key: string): (() => void) | undefined => {
    const own = taken.get(key) ?? 0;
    if (total >= all || own >= each) return undefined;
    total++;
    taken.set(key, own + 1);
    let isBack = false;
    return () => {
      if (isBack) return;
      isBack = true;
      total--;
      const left = (taken.get(key) ?? 1) - 1;
      if (left > 0) taken.set(key, left);
      else taken.delete(key);
    };
  };
}

interface Options {
  /** The longest time in milliseconds until the next piece can leave, and for the whole file. */
  stalled: number;
  whole: number;
  /** Called exactly once, however it ends. */
  onEnd: () => void;
  /**
   * Called when one of the limits is over. Has to end the connection, because the stream alone
   * cannot while the receiver takes nothing.
   */
  giveUp: (reason: 'stalled' | 'whole') => void;
}

/**
 * Makes each piece only once the one before has left for the receiver. `next` returns undefined
 * after the last one.
 */
export function sendInPieces(
  next: () => Promise<Uint8Array | undefined>,
  { stalled, whole, onEnd, giveUp }: Options
): ReadableStream<Uint8Array> {
  let hasEnded = false;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  let limit: ReturnType<typeof setTimeout> | undefined;
  let wait = () => {};
  const end = () => {
    if (hasEnded) return;
    hasEnded = true;
    clearTimeout(waiting);
    clearTimeout(limit);
    onEnd();
  };
  return new ReadableStream<Uint8Array>(
    {
      start(controller) {
        const stop = (reason: 'stalled' | 'whole') => {
          end();
          controller.error(new Error('The receiver was too slow'));
          giveUp(reason);
        };
        limit = setTimeout(() => stop('whole'), whole);
        wait = () => {
          waiting = setTimeout(() => stop('stalled'), stalled);
        };
        wait();
      },
      async pull(controller) {
        clearTimeout(waiting);
        try {
          const piece = await next();
          // The receiver may have gone in the meantime.
          if (hasEnded) return;
          if (piece) {
            controller.enqueue(piece);
            wait();
          } else {
            controller.close();
            end();
          }
        } catch (error) {
          end();
          throw error;
        }
      },
      cancel: end
    },
    // Nothing is made in advance.
    { highWaterMark: 0 }
  );
}
