// Transactions for the same event wait for each other. On a busy machine, that can take longer than
// one of them may keep its connection.

/** How long a query waits for a lock before it fails and frees its connection for others. */
export const LOCK_TIMEOUT = 500;

/** The pauses before the next attempts. Nobody holds a connection during them. */
const PAUSES = [100, 200];
/** How long the attempts of one request may take together. */
const PATIENCE = 2_000;

/** True when a query has waited too long for a lock. Its transaction has written nothing then. */
export function isLockTimeout(error: unknown): boolean {
  // Drizzle wraps the error of the driver.
  const { code, cause } = Object(error) as { code?: unknown; cause?: unknown };
  return code === '55P03' || (Object(cause) as { code?: unknown }).code === '55P03';
}

/**
 * Runs an action again when it has waited too long for a lock. So everything that it does has to
 * belong to one transaction. All other errors end it at once. Actions of the same result of
 * `patiently()` share the pauses and the time.
 */
export function patiently() {
  const pauses = [...PAUSES];
  let lost = 0;
  return async <Result>(action: () => Promise<Result>): Promise<Result> => {
    for (;;) {
      const start = performance.now();
      try {
        return await action();
      } catch (error) {
        if (!isLockTimeout(error)) throw error;
        lost += performance.now() - start;
        const pause = pauses.shift();
        if (pause === undefined || lost + pause + LOCK_TIMEOUT > PATIENCE) throw error;
        await new Promise((resolve) => setTimeout(resolve, pause));
        lost += pause;
      }
    }
  };
}
