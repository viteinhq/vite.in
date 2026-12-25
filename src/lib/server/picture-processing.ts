import { spawn } from 'node:child_process';
import { PICTURE_WIDTHS } from '#lib/picture.ts';
import type { PictureFormat } from './picture-format.ts';
import code from './picture-process.ts?raw';

/** More would need too much memory. A photo of a phone has 12 to 50 million. */
export const MAX_PIXELS = 50_000_000;
const TIME_LIMIT = 15_000;
/** No result comes near this. It limits what a process could send that does not behave. */
const MAX_RESULT = 32 * 1024 * 1024;

/** The exit codes of `picture-process.ts`. */
const REASONS: Record<number, 'unreadable' | 'pixels'> = { 10: 'unreadable', 11: 'pixels' };

export type Processed = Buffer[] | 'unreadable' | 'pixels' | 'slow' | 'failed' | 'gone';

/** Takes the pictures out of the answer, see `picture-process.ts`. */
function split(answer: Buffer): Buffer[] | undefined {
  const start = 4 * PICTURE_WIDTHS.length;
  if (answer.length < start) return undefined;
  let at = start;
  const pictures = PICTURE_WIDTHS.map((_, index) => {
    const length = answer.readUInt32BE(4 * index);
    at += length;
    return answer.subarray(at - length, at);
  });
  return at === answer.length && pictures.every(({ length }) => length > 0) ? pictures : undefined;
}

/**
 * Turns an uploaded picture into the files of `PICTURE_WIDTHS`, without anything else that it
 * contained. A process of its own does the work. So the time limit ends the work and not only the
 * waiting, its memory is free again afterwards, and a picture that makes the library fail does not
 * end the app. The process gets no settings and therefore no secret.
 *
 * `gone` when the visitor has left. Nothing is left running when this returns.
 */
export function processPicture(
  input: Uint8Array,
  format: PictureFormat,
  signal: AbortSignal,
  timeLimit = TIME_LIMIT
): Promise<Processed> {
  if (signal.aborted) return Promise.resolve('gone');
  const child = spawn(
    process.execPath,
    [
      ...['--input-type=module-typescript', '--eval', code, '--'],
      ...[format, String(MAX_PIXELS), ...PICTURE_WIDTHS.map(String)]
    ],
    // Fewer areas of memory, for the same work.
    { env: { MALLOC_ARENA_MAX: '2' }, stdio: ['pipe', 'pipe', 'ignore'] }
  );
  let ended: 'slow' | 'gone' | 'failed' | undefined;
  const end = (reason: typeof ended) => {
    ended ??= reason;
    // Works in every state, also while the library is busy.
    child.kill('SIGKILL');
  };
  const chunks: Buffer[] = [];
  let size = 0;
  child.stdout.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_RESULT) end('failed');
    else chunks.push(chunk);
  });
  // The process may end before it has read everything.
  child.stdin.on('error', () => {});
  child.stdin.end(input);

  const timer = setTimeout(() => end('slow'), timeLimit);
  const leave = () => end('gone');
  signal.addEventListener('abort', leave);
  const { promise, resolve } = Promise.withResolvers<Processed>();
  const fail = (reason: string) => {
    console.error(`A picture could not be processed (${reason})`);
    resolve('failed');
  };
  child.once('error', (error: NodeJS.ErrnoException) => fail(`code ${error.code}`));
  child.once('close', (exitCode, killedBy) => {
    if (ended) return resolve(ended);
    const result = exitCode === 0 ? split(Buffer.concat(chunks)) : REASONS[exitCode ?? -1];
    if (result) resolve(result);
    // Such as SIGKILL, when the computer had no memory left.
    else fail(killedBy ? `signal ${killedBy}` : `exit code ${exitCode}`);
  });
  return promise.finally(() => {
    clearTimeout(timer);
    signal.removeEventListener('abort', leave);
  });
}
