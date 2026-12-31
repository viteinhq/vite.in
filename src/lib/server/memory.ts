import { readFileSync, writeFileSync } from 'node:fs';

// The app imports this, and it is also the beginning of the text of every process of
// `own-process.ts`. So it must not import other files of the app, and it must do nothing by itself.

const MEGABYTE = 1024 * 1024;
/** What always stays free for the app, in bytes. */
const RESERVE = 64 * MEGABYTE;
/**
 * What has to be free to start a process, in bytes. Until its own code runs, Linux might end the app
 * instead, and by then it already needs about 60 MB.
 */
export const NEEDED_TO_START = RESERVE + 64 * MEGABYTE;
/** How often a process looks, in milliseconds. The library needs about 30 to fill the reserve. */
const CHECK_EVERY = 5;

const numberIn = (text: string, name: string) =>
  Number(new RegExp(`^${name}:?\\s+(\\d+)`, 'm').exec(text)?.[1] ?? 0);

/** What the container may still use, in bytes. Infinite without a limit. */
function roomInContainer(folder: string, freeSwap: number): number {
  const read = (name: string) => readFileSync(`${folder}/memory.${name}`, 'utf8');
  /** The text is `max` without a limit. */
  const limitIn = (name: string) => {
    const text = read(name).trim();
    return text === 'max' ? Infinity : Number(text);
  };
  try {
    const limit = limitIn('max');
    if (limit === Infinity) return limit;
    // Linux gives up copies of files when it needs their memory, except those that are in use.
    const files = read('stat');
    const [inactive, active, used] = ['inactive_file', 'active_file', 'file_mapped'].map((name) =>
      numberIn(files, name)
    ) as [number, number, number];
    const copies = Math.max(inactive + active - used, 0);
    const swap = Math.min(limitIn('swap.max') - Number(read('swap.current')), freeSwap);
    return limit - Number(read('current')) + copies + swap;
  } catch {
    // Not in a container, or in one of an older system.
    return Infinity;
  }
}

/**
 * How many bytes this process and all others together may still use, before Linux ends one of them.
 * Infinite where nobody knows, such as on a Mac.
 */
export function freeMemory(system = '/proc/meminfo', container = '/sys/fs/cgroup'): number {
  try {
    const text = readFileSync(system, 'utf8');
    const [available, swap] = ['MemAvailable', 'SwapFree'].map(
      (name) => 1024 * numberIn(text, name)
    ) as [number, number];
    return Math.min(available + swap, roomInContainer(container, swap));
  } catch {
    return Infinity;
  }
}

/**
 * Ends this process as soon as memory gets short, so that the app keeps running. Only for the
 * processes of `own-process.ts`.
 */
export function guardMemory(): void {
  try {
    // If Linux is faster, it ends this process first. That alone is not enough: while it still takes
    // back the memory of this process, it may end the app as well.
    writeFileSync('/proc/self/oom_score_adj', '1000');
  } catch {
    // Other systems have no such setting.
  }
  setInterval(() => {
    if (freeMemory() < RESERVE) process.kill(process.pid, 'SIGKILL');
  }, CHECK_EVERY).unref();
}
