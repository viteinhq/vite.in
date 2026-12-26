import { spawn, type ChildProcess } from 'node:child_process';
import { PICTURE_WIDTHS } from '#lib/picture.ts';
import type { PictureFormat } from './picture-format.ts';
import code from './picture-process.ts?raw';

/** More would need too much memory. A photo of a phone has 12 to 50 million. */
const MAX_PIXELS = 50_000_000;
/** The longest side. Panoramas of phones have up to about 17,000 pixels. */
const MAX_SIDE = 30_000;
/**
 * All pixels as the library holds them, in bytes: 50 million with four colours of 8 bits. With 16
 * bits, a photo of that size would not fit into the largest file anyway.
 */
const MAX_BYTES = 200_000_000;
const LIMITS = [MAX_PIXELS, MAX_SIDE, MAX_BYTES];
const TIME_LIMIT = 15_000;
/** No result comes near this. It limits what a process could send that does not behave. */
const MAX_RESULT = 32 * 1024 * 1024;

/** What Node gets to run `picture-process.ts`. */
export const processArguments = (format: PictureFormat, code: string): string[] => [
  ...['--input-type=module-typescript', '--eval', code, '--'],
  ...[format, ...[...LIMITS, ...PICTURE_WIDTHS].map(String)]
];

/** All settings of this process. Fewer areas of memory, for the same work. */
export const PROCESS_ENV = { MALLOC_ARENA_MAX: '2' };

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
  const { promise, resolve } = Promise.withResolvers<Processed>();
  let hasFailed = false;
  const fail = (reason: string) => {
    // A process that cannot start may report an error and its end.
    if (hasFailed) return;
    hasFailed = true;
    console.error(`A picture could not be processed (${reason})`);
    resolve('failed');
  };
  let child: ChildProcess;
  try {
    child = spawn(process.execPath, processArguments(format, code), {
      env: PROCESS_ENV,
      stdio: ['pipe', 'pipe', 'ignore']
    });
  } catch (error) {
    fail(`code ${(error as NodeJS.ErrnoException).code}`);
    return promise;
  }
  // Before everything else: without it, a process that cannot start would end the app.
  child.once('error', (error: NodeJS.ErrnoException) => fail(`code ${error.code}`));
  // Missing when the system has nothing left for them.
  const { stdin, stdout } = child;
  if (!stdin || !stdout) return promise;
  let ended: 'slow' | 'gone' | 'failed' | undefined;
  const end = (reason: typeof ended) => {
    ended ??= reason;
    // Works in every state, also while the library is busy.
    child.kill('SIGKILL');
  };
  const chunks: Buffer[] = [];
  let size = 0;
  stdout.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_RESULT) end('failed');
    else chunks.push(chunk);
  });
  // The process may end before it has read everything.
  stdin.on('error', () => {});
  stdin.end(input);

  const timer = setTimeout(() => end('slow'), timeLimit);
  const leave = () => end('gone');
  signal.addEventListener('abort', leave);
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
