import { spawn, type ChildProcess } from 'node:child_process';
import { freeMemory, NEEDED_TO_START } from './memory.ts';
import memory from './memory.ts?raw';
import { createPlaces } from './places.ts';

// Everything that `sharp` does happens in a process of its own, with these settings and limits.

/** How long somebody waits for a turn, in milliseconds. */
export const PATIENCE = 15_000;
/** How long the work may take. */
const TIME_LIMIT = 15_000;
/** No result comes near this. It limits what a process could send that does not behave. */
const MAX_RESULT = 32 * 1024 * 1024;

/**
 * The places of all these processes, for uploads and for the pictures in chats together. So however
 * much arrives at once, they never need more memory than `docs/betrieb.md` says.
 */
export const processing = createPlaces(2, PATIENCE);

/** All settings of such a process. Fewer areas of memory, for the same work. */
export const PROCESS_ENV = { MALLOC_ARENA_MAX: '2' };

/**
 * What Node gets to run a file of the app whose text is part of the build. It ends
 * before the app has no memory left, see `memory.ts`.
 */
export const argumentsFor = (code: string, values: string[]): string[] => [
  ...[
    '--input-type=module-typescript',
    '--eval',
    `${memory}\nguardMemory();\n${code}`,
    '--',
    ...values
  ]
];

export type Ended =
  | { result: Buffer }
  /** The process has ended by itself with another exit code. */
  | { exitCode: number }
  | { problem: 'slow' | 'gone' }
  /** Safe to log, such as `signal SIGKILL`. */
  | { problem: 'failed'; reason: string };

/**
 * Runs code in a process of its own. So the time limit ends the work and not only the waiting, its
 * memory is free again afterwards, and nothing that makes a library fail ends the app. The process
 * gets no settings and therefore no secret.
 *
 * `gone` when the signal says so. Nothing is left running when this returns.
 */
export function runProcess(
  processArguments: string[],
  input: Uint8Array,
  signal: AbortSignal,
  timeLimit = TIME_LIMIT
): Promise<Ended> {
  if (signal.aborted) return Promise.resolve({ problem: 'gone' });
  if (freeMemory() < NEEDED_TO_START) {
    return Promise.resolve({ problem: 'failed', reason: 'not enough memory' });
  }
  const { promise, resolve } = Promise.withResolvers<Ended>();
  // A process that cannot start may report an error and its end. The first one counts.
  const fail = (reason: string) => resolve({ problem: 'failed', reason });
  let child: ChildProcess;
  try {
    child = spawn(process.execPath, processArguments, {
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
  let ended: 'slow' | 'gone' | 'large' | undefined;
  const end = (reason: typeof ended) => {
    ended ??= reason;
    // Works in every state, also while the library is busy.
    child.kill('SIGKILL');
  };
  const chunks: Buffer[] = [];
  let size = 0;
  stdout.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_RESULT) end('large');
    else chunks.push(chunk);
  });
  // The process may end before it has read everything.
  stdin.on('error', () => {});
  stdin.end(input);

  const timer = setTimeout(() => end('slow'), timeLimit);
  const leave = () => end('gone');
  signal.addEventListener('abort', leave);
  child.once('close', (exitCode, killedBy) => {
    if (ended === 'large') return fail('result too large');
    if (ended) return resolve({ problem: ended });
    if (exitCode === 0) return resolve({ result: Buffer.concat(chunks) });
    // Such as SIGKILL, when the computer had no memory left.
    if (killedBy || exitCode === null) return fail(`signal ${killedBy}`);
    resolve({ exitCode });
  });
  return promise.finally(() => {
    clearTimeout(timer);
    signal.removeEventListener('abort', leave);
  });
}
