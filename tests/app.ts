import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const entry = path.join(root, 'build/index.js');

const SETTINGS = [
  'ORIGIN',
  'DATABASE_URL',
  'PORT',
  'RETENTION_DAYS',
  'BODY_SIZE_LIMIT',
  'DATA_DIR',
  'KEEP_ALIVE_TIMEOUT',
  'CREATE_CODE',
  'OPERATOR_CONTACT',
  'POWERED_BY'
] as const;
export type Settings = Partial<Record<(typeof SETTINGS)[number], string>>;

/** With both, nothing is missing that the app would mention at its start. Only exist in tests. */
export const COMPLETE = {
  CREATE_CODE: 'an invented code',
  OPERATOR_CONTACT: 'Kim Muster <kim@example.com>'
} satisfies Settings;

/** Longer than any start or end takes, but shorter than the time limit of the tests. */
const END_LIMIT_MS = 20_000;

/** Waits until a process has ended. Kills it when that takes too long, so that it never stays. */
export async function endOf(child: ChildProcess): Promise<number | null> {
  const limit = setTimeout(() => child.kill('SIGKILL'), END_LIMIT_MS);
  try {
    if (child.exitCode === null && child.signalCode === null) await once(child, 'exit');
    return child.exitCode;
  } finally {
    clearTimeout(limit);
  }
}

/** Asks the system for a port that nothing uses. */
export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/**
 * Starts the production build, the same code the image will ship, with exactly these settings.
 * Node loads the module `probe` before the app.
 */
export function startApp(settings: Settings, probe?: URL) {
  if (!existsSync(entry)) throw new Error('Run `pnpm build` first.');
  const env: NodeJS.ProcessEnv = { ...process.env, HOST: '127.0.0.1' };
  for (const name of SETTINGS) delete env[name];
  Object.assign(env, settings);

  const child = spawn(process.execPath, [...(probe ? ['--import', probe.href] : []), entry], {
    cwd: root,
    env
  });
  let output = '';
  const closed = once(child, 'close');
  /** Resolves with the exit code, once all output has arrived. */
  const ended = async () => {
    const code = await endOf(child);
    await closed;
    return code;
  };
  const listening = new Promise<void>((resolve, reject) => {
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      if (output.includes('Listening on')) resolve();
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('close', () => reject(new Error(`The app did not start:\n${output}`)));
  });
  // Tests that expect a failed start only look at `exited`.
  listening.catch(() => {});

  return {
    listening,
    ended,
    pid: child.pid,
    output: () => output,
    signal: (name: NodeJS.Signals) => child.kill(name),
    async stop() {
      child.kill();
      await ended();
    }
  };
}
