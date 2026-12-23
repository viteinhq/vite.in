import { spawnSync } from 'node:child_process';

const result = spawnSync('docker', ['info'], { stdio: 'ignore', timeout: 20_000 });

if (result.status !== 0) {
  const reason =
    result.error && 'code' in result.error && result.error.code === 'ENOENT'
      ? 'The docker command was not found.'
      : 'Docker is installed but not responding.';
  console.error(
    [
      '',
      `pnpm check needs Docker for the database and image tests. ${reason}`,
      'Start Docker (or install it from https://docs.docker.com/get-docker/) and try again.',
      'Without Docker you can still run: pnpm check:quick',
      ''
    ].join('\n')
  );
  process.exit(1);
}
