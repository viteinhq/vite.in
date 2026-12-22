import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const entry = path.join(root, 'build/index.js');

/** Starts the production build, the same code the image will ship. */
export function startApp(databaseUrl: string | undefined) {
  if (!existsSync(entry)) throw new Error('Run `pnpm build` first.');
  const env: NodeJS.ProcessEnv = { ...process.env, HOST: '127.0.0.1', PORT: '0' };
  delete env.DATABASE_URL;
  delete env.RETENTION_DAYS;
  if (databaseUrl) env.DATABASE_URL = databaseUrl;

  const child = spawn(process.execPath, [entry], { cwd: root, env });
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
    async stop() {
      child.kill();
      await exited;
    }
  };
}
