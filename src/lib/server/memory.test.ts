import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { freeMemory } from './memory.ts';
import memory from './memory.ts?raw';

const MEGABYTE = 1024 * 1024;
let folder: string;
let system: string;

beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'vitein-memory-'));
  system = path.join(folder, 'meminfo');
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** What Linux says about the whole system, in MB. */
const setSystem = (available: number, swap = 0) =>
  writeFileSync(
    system,
    `MemTotal:  9999999 kB\nMemAvailable: ${available * 1024} kB\nSwapFree:  ${swap * 1024} kB\n`
  );
/** What Linux says about the container, in MB. Without a limit, it says `max`. */
const setContainer = (values: Record<string, number | 'max'>, copies = [0, 0, 0]) => {
  const all = { max: 'max', current: 0, 'swap.max': 0, 'swap.current': 0, ...values };
  for (const [name, value] of Object.entries(all)) {
    const text = typeof value === 'number' ? value * MEGABYTE : value;
    writeFileSync(path.join(folder, `memory.${name}`), `${text}\n`);
  }
  const names = ['file_mapped', 'inactive_file', 'active_file'];
  const lines = names.map((name, index) => `${name} ${(copies[index] ?? 0) * MEGABYTE}`);
  writeFileSync(path.join(folder, 'memory.stat'), ['anon 5', ...lines, ''].join('\n'));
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

test('a guarded process runs while there is memory, and ends itself before nothing is left', async () => {
  setSystem(1000);
  setContainer({ max: 400, current: 300 });
  const text = memory.replace('/proc/meminfo', system).replace('/sys/fs/cgroup', folder);
  const code = `${text}\nguardMemory();\nsetTimeout(() => console.log('works'), 200);\nsetTimeout(() => {}, 20_000);`;
  const child = spawn(process.execPath, ['--input-type=module-typescript', '--eval', code], {
    stdio: ['ignore', 'pipe', 'inherit']
  });
  try {
    const end = once(child, 'exit');
    // More than one look has found enough by then.
    expect(String((await once(child.stdout, 'data'))[0])).toBe('works\n');
    setContainer({ max: 400, current: 340 });
    expect(await end).toEqual([null, 'SIGKILL']);
  } finally {
    child.kill('SIGKILL');
  }
}, 15_000);
