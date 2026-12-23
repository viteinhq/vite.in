import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Runs a Docker command and returns its output. Fails with the output of Docker. */
export async function docker(args: string[], env: NodeJS.ProcessEnv = process.env) {
  const { stdout, stderr } = await run('docker', args, { env, maxBuffer: 64 * 1024 * 1024 });
  return (stdout + stderr).trim();
}

/** Repeats a check until it succeeds. */
export async function waitFor(what: string, check: () => Promise<boolean>, seconds = 60) {
  const end = Date.now() + seconds * 1000;
  while (!(await check().catch(() => false))) {
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
