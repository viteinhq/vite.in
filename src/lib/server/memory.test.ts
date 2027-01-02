import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { freeMemory } from './memory.ts';
import { argumentsFor } from './own-process.ts';

const MEGABYTE = 1024 * 1024;
let folder: string;
let system: string;

beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'vitein-memory-'));
  system = path.join(folder, 'meminfo');
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** Replaces the file at once, because the processes read it all the time. */
const write = (file: string, text: string) => {
  writeFileSync(`${file}.new`, text);
  renameSync(`${file}.new`, file);
};
/** What Linux says about the whole system, in MB. */
const setSystem = (available: number, swap = 0) =>
  write(
    system,
    `MemTotal:  9999999 kB\nMemAvailable: ${available * 1024} kB\nSwapFree:  ${swap * 1024} kB\n`
  );
/** What Linux says about the container, in MB. Without a limit, it says `max`. */
const setContainer = (values: Record<string, number | 'max'>, copies = [0, 0, 0]) => {
  const all = { max: 'max', current: 0, 'swap.max': 0, 'swap.current': 0, ...values };
  for (const [name, value] of Object.entries(all)) {
    const text = typeof value === 'number' ? value * MEGABYTE : value;
    write(path.join(folder, `memory.${name}`), `${text}\n`);
  }
  const names = ['file_mapped', 'inactive_file', 'active_file'];
  const lines = names.map((name, index) => `${name} ${(copies[index] ?? 0) * MEGABYTE}`);
  write(path.join(folder, 'memory.stat'), ['anon 5', ...lines, ''].join('\n'));
};
const free = () => freeMemory(system, folder) / MEGABYTE;

test('without a container, the memory and the swap of the system count', () => {
  setSystem(300, 50);
  expect(free()).toBe(350);
});

test('the smaller one of system and container counts', () => {
  setSystem(1000);
  setContainer({ max: 400, current: 150 });
  expect(free()).toBe(250);
  setSystem(100);
  expect(free()).toBe(100);
  setContainer({ current: 150 });
  expect(free()).toBe(100);
});

test('copies of files count as free, unless they are in use', () => {
  setSystem(1000);
  setContainer({ max: 400, current: 390 }, [60, 100, 160]);
  expect(free()).toBe(210);
});

test('swap only counts as far as both the container and the system have some', () => {
  setSystem(1000, 500);
  setContainer({ max: 400, current: 300, 'swap.max': 80, 'swap.current': 20 });
  expect(free()).toBe(160);
  setContainer({ max: 400, current: 300, 'swap.max': 'max' });
  expect(free()).toBe(600);
  setContainer({ max: 400, current: 300, 'swap.max': 0 });
  expect(free()).toBe(100);
});

test('nothing is limited where nobody knows', () => {
  expect(free()).toBe(Infinity);
});

test('a system that cannot count swap in containers still has the limit of the container', () => {
  setSystem(1000, 500);
  setContainer({ max: 400, current: 390 });
  rmSync(path.join(folder, 'memory.swap.max'));
  rmSync(path.join(folder, 'memory.swap.current'));
  expect(free()).toBe(10);
});

test('a system that does not say what is available has no limit of its own', () => {
  write(system, 'MemTotal:  9999999 kB\nMemFree:  9999 kB\n');
  expect(free()).toBe(Infinity);
  setContainer({ max: 400, current: 300 });
  expect(free()).toBe(100);
});

describe('a process of the app', { timeout: 20_000 }, () => {
  const children: ChildProcess[] = [];
  afterEach(() => children.splice(0).forEach((child) => child.kill('SIGKILL')));

  /** Starts one as the app does, except that it reads the numbers of this test. */
  const start = async (megabytes = 0) => {
    const code = `const held = Buffer.alloc(${megabytes * MEGABYTE}, 1);
      setTimeout(() => console.log('works'), 200);
      setTimeout(() => held.length, 60_000);`;
    const values = argumentsFor(code, []).map((value) =>
      value.replace('/proc/meminfo', system).replace('/sys/fs/cgroup', folder)
    );
    const child = spawn(process.execPath, values, { stdio: ['ignore', 'pipe', 'inherit'] });
    children.push(child);
    const end = once(child, 'exit');
    // By then, it has looked more than once.
    expect(String((await once(child.stdout, 'data'))[0])).toBe('works\n');
    return { child, end };
  };
  const isRunning = ({ child }: { child: ChildProcess }) =>
    child.exitCode === null && child.signalCode === null;

  test('runs while there is memory, and ends itself before nothing is left', async () => {
    setSystem(1000);
    setContainer({ max: 400, current: 300 });
    const { end } = await start(0);
    setContainer({ max: 400, current: 340 });
    expect(await end).toEqual([null, 'SIGKILL']);
  });

  test.runIf(process.platform === 'linux')('is the first one that Linux would end', async () => {
    setSystem(1000);
    const { child } = await start(0);
    expect(readFileSync(`/proc/${child.pid}/oom_score_adj`, 'utf8')).toBe('1000\n');
  });

  test.runIf(process.platform === 'linux').each([true, false])(
    'ends before a smaller one, which goes on (started first: %s)',
    async (isLargeFirst) => {
      setSystem(1000);
      setContainer({ max: 400, current: 300 });
      const sizes = isLargeFirst ? [100, 0] : [0, 100];
      const first = await start(sizes[0]);
      const second = await start(sizes[1]);
      const [large, small] = isLargeFirst ? [first, second] : [second, first];
      setContainer({ max: 400, current: 345 });
      // Without `await`, so that the ended process stays in the list, as when the app is busy.
      const hasEnded = () => /\) Z /.test(readFileSync(`/proc/${large.child.pid}/stat`, 'utf8'));
      const giveUpAt = Date.now() + 5000;
      while (!hasEnded() && Date.now() < giveUpAt);
      // The other one looks several times while the ended one is still there.
      const until = Date.now() + 50;
      while (Date.now() < until);
      setContainer({ max: 400, current: 300 });
      expect(await large.end).toEqual([null, 'SIGKILL']);
      await setTimeout(100);
      expect(isRunning(small)).toBe(true);
      setContainer({ max: 400, current: 345 });
      expect(await small.end).toEqual([null, 'SIGKILL']);
    }
  );

  test.runIf(process.platform === 'linux')(
    'does not wait for a larger one when almost nothing is left',
    async () => {
      setSystem(1000);
      setContainer({ max: 400, current: 300 });
      const large = await start(100);
      const small = await start();
      // It cannot end itself any more.
      large.child.kill('SIGSTOP');
      setContainer({ max: 400, current: 345 });
      await setTimeout(200);
      expect(isRunning(small)).toBe(true);
      setContainer({ max: 400, current: 375 });
      expect(await small.end).toEqual([null, 'SIGKILL']);
    }
  );
});
