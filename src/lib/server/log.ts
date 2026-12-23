import { safeDetails } from './db/migrate.ts';

/** The lines of the stack that name functions and files, without the message above them. */
function places({ message, stack }: Error): string[] {
  if (typeof stack !== 'string' || !stack.includes(message)) return [];
  return stack
    .slice(stack.indexOf(message) + message.length)
    .split('\n')
    .filter((line) => /^ +at /.test(line));
}

/**
 * Describes an unexpected error and its causes for the log: kind, database code and place.
 * Leaves out every message and all other fields, because they can contain names, notes, hashes
 * or secret links. Postgres for example repeats the whole row in `detail`.
 */
export function describeError(error: unknown): string {
  const lines: string[] = [];
  const seen = new Set<unknown>();
  for (let e = error; e instanceof Error && !seen.has(e); e = e.cause) {
    seen.add(e);
    const details = safeDetails(e);
    lines.push((e.constructor?.name ?? 'Error') + (details && ` (${details})`), ...places(e));
  }
  return lines.join('\n') || 'Unknown error';
}
