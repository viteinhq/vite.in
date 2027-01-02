import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo, type Server } from 'node:net';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { COMPLETE, endOf, freePort, startApp } from '../app.ts';

const root = path.resolve(import.meta.dirname, '../..');
const DATA = /Example|Failing row|Failed query/;
const DESCRIPTION = 'code 23514, table event, constraint event_max_companions_check';

const probe = (kind: string) => {
  const url = new URL('process-error-probe.ts', import.meta.url);
  url.searchParams.set('kind', kind);
  return url;
};

// Accepts connections but never answers. So the app stays in the middle of its start.
let database: Server;
let settings: typeof COMPLETE & { ORIGIN: string; PORT: string; DATABASE_URL: string };

beforeEach(async () => {
  database = createServer((socket) => socket.on('error', () => {}));
  await once(database.listen(0, '127.0.0.1'), 'listening');
  const port = await freePort();
  settings = {
    ...COMPLETE,
    ORIGIN: `http://localhost:${port}`,
    PORT: String(port),
    DATABASE_URL: `postgres://app@127.0.0.1:${(database.address() as AddressInfo).port}/vitein`
  };
});

afterEach(() => {
  database.close();
});

test.each([
  ['a rejected promise', 'rejection', DESCRIPTION],
  ['an error in a timer', 'timer', DESCRIPTION],
  ['a rejected promise without an error', 'rejected text', 'Unknown error'],
  ['an error that cannot be read', 'unreadable', 'Unknown error'],
  ['a second error while the app ends', 'second error', DESCRIPTION]
])('%s ends the app and is logged without data', async (_, kind, description) => {
  const app = startApp(settings, probe(kind));
  await Promise.race([once(database, 'connection'), app.ended()]);
  app.signal('SIGUSR2');
  expect(await app.ended()).toBe(1);
  expect(app.output()).toMatch(/^Unexpected error, the app stops: /);
  expect(app.output()).toContain(description);
  expect(app.output()).not.toMatch(DATA);
});

test('an error is already handled while the settings are read', async () => {
  // Without ORIGIN, the app would end with another message right after that.
  const app = startApp({ DATABASE_URL: settings.DATABASE_URL }, probe('settings'));
  expect(await app.ended()).toBe(1);
  expect(app.output()).toMatch(/^Unexpected error, the app stops: /);
  expect(app.output()).toContain(DESCRIPTION);
  expect(app.output()).not.toMatch(DATA);
});

describe.each([
  ['while the settings are read', 'settings, full pipe'],
  ['during the migration', 'full pipe']
])('with a full log %s', (_, kind) => {
  test.each([
    ['arrives if the log is read late', true],
    ['does not keep the app running if nobody reads the log', false]
  ])('the description %s', async (_, isRead) => {
    const child = spawn(
      process.execPath,
      ['--import', probe(kind).href, path.join(root, 'build/index.js')],
      {
        cwd: root,
        env: { ...process.env, ...settings, HOST: '127.0.0.1' },
        stdio: ['ignore', 'ignore', 'pipe', 'ipc']
      }
    );
    const exited = endOf(child);
    const closed = once(child, 'close');
    const full = once(child, 'message');
    if (kind === 'full pipe') {
      await Promise.race([once(database, 'connection'), exited]);
      child.kill('SIGUSR2');
    }
    await Promise.race([full, exited]);
    let output = '';
    if (isRead) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      child.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));
      await closed;
    }
    expect(await exited).toBe(1);
    expect(output.includes(DESCRIPTION)).toBe(isRead);
    expect(output).not.toMatch(DATA);
  });
});
