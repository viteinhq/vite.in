const UNKNOWN = 'Unknown error';

/** No real error has more causes. Ends the description of an error that always names another one. */
const MAX_CAUSES = 20;

/** Names the parts of an error that never contain guest data. Empty if there are none. */
export function safeDetails(error: unknown): string {
  const { code, table, constraint } = Object(error) as Record<string, unknown>;
  return Object.entries({ code, table, constraint })
    .filter(([, value]) => value)
    .map(([key, value]) => `${key} ${String(value)}`)
    .join(', ');
}

/** The lines of the stack that name functions and files, without the message above them. */
function places(error: Error): string[] {
  // Anybody can overwrite these fields, whatever their type says.
  const { message, stack } = error as { message: unknown; stack?: unknown };
  if (typeof message !== 'string' || typeof stack !== 'string') return [];
  if (!stack.includes(message)) return [];
  return stack
    .slice(stack.indexOf(message) + message.length)
    .split('\n')
    .filter((line) => /^ +at /.test(line));
}

/**
 * Describes an unexpected error and its causes for the log: kind, database code and place.
 * Leaves out every message and all other fields, because they can contain names, notes, hashes
 * or secret links. Postgres for example repeats the whole row in `detail`.
 * Never throws. An error that cannot be read results in a fixed text.
 */
export function describeError(error: unknown): string {
  try {
    const lines: string[] = [];
    const seen = new Set<unknown>();
    for (
      let e = error;
      e instanceof Error && !seen.has(e) && seen.size <= MAX_CAUSES;
      e = e.cause
    ) {
      seen.add(e);
      const details = safeDetails(e);
      lines.push((e.constructor?.name ?? 'Error') + (details && ` (${details})`), ...places(e));
    }
    return lines.join('\n') || UNKNOWN;
  } catch {
    return UNKNOWN;
  }
}
