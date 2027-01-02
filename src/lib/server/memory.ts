import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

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

/** Undefined when the text does not contain the name. */
const numberIn = (text: string, name: string): number | undefined => {
  const found = new RegExp(`^${name}:?\\s+(\\d+)`, 'm').exec(text)?.[1];
  return found === undefined ? undefined : Number(found);
};

/** What the container may still use, in bytes. Infinite without a limit. */
function roomInContainer(folder: string, freeSwap: number): number {
  const read = (name: string) => readFileSync(`${folder}/memory.${name}`, 'utf8');
  /** The text is `max` without a limit. */
  const limitIn = (name: string) => {
    const text = read(name).trim();
    return text === 'max' ? Infinity : Number(text);
  };
  const freeSwapInContainer = () => {
    try {
      return limitIn('swap.max') - Number(read('swap.current'));
    } catch {
      // The system cannot count it. Rather too little than no limit at all.
      return 0;
    }
  };
  try {
    const limit = limitIn('max');
    if (limit === Infinity) return limit;
    // Linux gives up copies of files when it needs their memory, except those that are in use.
    const files = read('stat');
    const bytes = (name: string) => numberIn(files, name) ?? 0;
    const copies = bytes('inactive_file') + bytes('active_file') - bytes('file_mapped');
    const swap = Math.min(freeSwapInContainer(), freeSwap);
    return limit - Number(read('current')) + Math.max(copies, 0) + swap;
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
    const swap = 1024 * (numberIn(text, 'SwapFree') ?? 0);
    const available = 1024 * (numberIn(text, 'MemAvailable') ?? Infinity);
    return Math.min(available + swap, roomInContainer(container, swap));
  } catch {
    return Infinity;
  }
}

/** The numbers of the processes that the app has started, or of all where Linux has no such list. */
function listProcesses(): string[] {
  const app = process.ppid;
  try {
    // Fast, however many processes there are. Memory gets less while this one looks.
    return readFileSync(`/proc/${app}/task/${app}/children`, 'utf8').trim().split(' ');
  } catch {
    try {
      return readdirSync('/proc').filter((name) => /^\d+$/.test(name));
    } catch {
      return [];
    }
  }
}

/**
 * True when the app has started another process that holds more memory than this one, or that is just
 * giving its memory back. Of two that hold the same, only one gets true.
 */
function isOtherLarger(): boolean {
  const processes = listProcesses().flatMap((id) => {
    try {
      // The name of the program comes first, in brackets, and may contain anything.
      const text = readFileSync(`/proc/${id}/stat`, 'utf8');
      const values = text.slice(text.lastIndexOf(')') + 2).split(' ');
      return [{ id: Number(id), parent: Number(values[1]), pages: Number(values[21]) }];
    } catch {
      // It has ended in the meantime.
      return [];
    }
  });
  const own = processes.find(({ id }) => id === process.pid);
  return processes.some(
    ({ id, parent, pages }) =>
      own &&
      parent === own.parent &&
      // One that is ending says 0, while Linux may still be taking its memory back.
      (pages === 0 || pages > own.pages || (pages === own.pages && id > own.id))
  );
}

/**
 * Ends this process as soon as memory gets short, so that the app keeps running. If there are two,
 * the larger one ends first, and the other one goes on if that is enough. Only for the processes of
 * `own-process.ts`.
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
    const free = freeMemory();
    if (free < RESERVE / 2 || (free < RESERVE && !isOtherLarger())) {
      process.kill(process.pid, 'SIGKILL');
    }
  }, CHECK_EVERY).unref();
}
