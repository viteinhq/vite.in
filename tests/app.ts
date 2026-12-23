import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const entry = path.join(root, 'build/index.js');

const SETTINGS = ['ORIGIN', 'DATABASE_URL', 'PORT', 'RETENTION_DAYS', 'BODY_SIZE_LIMIT'] as const;
type Settings = Partial<Record<(typeof SETTINGS)[number], string>>;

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
  const exited = new Promise<number | null>((resolve) => child.on('close', resolve));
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
    exited,
    output: () => output,
    signal: (name: NodeJS.Signals) => child.kill(name),
    async stop() {
      child.kill();
      await exited;
    }
  };
}
