import { writeSync } from 'node:fs';

// Runs before all other code of the app, so it only imports what belongs to Node.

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

/**
 * A line of the stack as V8 writes it: a file with line and column, or a fixed word for code that
 * has no file.
 */
const LOCATION = String.raw`(?:file:|node:|/|[A-Za-z]:\\|eval at |<anonymous>).*:\d+:\d+`;
const PLACE = new RegExp(
  String.raw`^ +at (?:.* \((?:${LOCATION}|<anonymous>|native|index \d+)\)|(?:async )?${LOCATION})$`
);

/**
 * The lines of the stack that name functions and files, without the message above them. None at all
 * if the stack does not consist of a first line, exactly this message and such lines. That happens
 * when somebody has changed the message, because the stack keeps the first one.
 */
function places(error: Error): string[] {
  // Anybody can overwrite these fields, whatever their type says.
  const { message, stack } = error as { message: unknown; stack?: unknown };
  if (typeof message !== 'string' || typeof stack !== 'string') return [];
  const start = stack.indexOf(`${message}\n`);
  if (start < 0) return [];
  // The name of the error. Without a message, a longer first line contains the previous one.
  const header = message ? /^(?:[^\n]*: )?$/ : /^[^\n:]*(?:: )?$/;
  const lines = stack.slice(start + message.length + 1).split('\n');
  return header.test(stack.slice(0, start)) && lines.every((line) => PLACE.test(line)) ? lines : [];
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

/** Writes to the log before it returns. Gives up after two seconds if nobody reads the log. */
function writeNow(text: string): void {
  try {
    // Once this stream is open, writing to a full pipe fails instead of waiting without limit.
    const { fd } = process.stderr;
    const pause = new Int32Array(new SharedArrayBuffer(4));
    let rest: Uint8Array = Buffer.from(`${text}\n`);
    for (let pauses = 0; rest.length > 0 && pauses < 200;) {
      try {
        rest = rest.subarray(writeSync(fd, rest));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') return;
        Atomics.wait(pause, 0, 0, 10);
        pauses++;
      }
    }
  } catch {
    // Without a log there is nothing left to do but to end.
  }
}

/** Logs a text that contains no data and ends the app at once, with exit code 1. */
export function stopApp(text: string): never {
  writeNow(text);
  // Other code could throw here or change the exit code.
  process.removeAllListeners('exit');
  process.exit(1);
}

/**
 * Ends the app on every error that nothing has caught, because its state is unknown then.
 * Replaces the default of Node, which logs such errors with all their data.
 */
export function stopOnUnexpectedErrors(): void {
  const stop = (error: unknown) =>
    stopApp(`Unexpected error, the app stops: ${describeError(error)}`);
  process.on('uncaughtException', stop);
  process.on('unhandledRejection', stop);
}
