import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { newToken } from '#lib/server/token.ts';
import { freePort } from '../app.ts';
import { request } from '../http.ts';
import { docker, waitFor } from './docker.ts';

const id = `vitein-proxy-${randomBytes(4).toString('hex')}`;
let folder: string;
let port: number;

beforeAll(async () => {
  port = await freePort();
  folder = mkdtempSync(path.join(tmpdir(), 'vitein-proxy-'));
  const guide = readFileSync(path.resolve(import.meta.dirname, '../../docs/betrieb.md'), 'utf8');
  const example = /```caddyfile\n([\s\S]*?)```/.exec(guide)?.[1];
  if (!example?.includes('example.com {')) throw new Error('The example is missing');
  // Only the address changes. A second site takes the place of the app and fails when asked to.
  writeFileSync(
    path.join(folder, 'Caddyfile'),
    `${example.replace('example.com {', ':8080 {')}
:3000 {
  @broken query broken=yes
  abort @broken
  respond "app"
}
`
  );
  await docker([
    ...['run', '--detach', '--name', id, '--publish', `127.0.0.1:${port}:8080`],
    ...['--volume', `${folder}:/etc/caddy:ro`, 'caddy:2-alpine']
  ]);
  await waitFor('Caddy starts', async () => (await request(port)).body === 'app');
}, 180_000);

afterAll(async () => {
  await docker(['rm', '--force', '--volumes', id]).catch(() => {});
  rmSync(folder, { recursive: true, force: true });
}, 60_000);

test('the proxy of the guide keeps secret links out of its log', async () => {
  const tokens = Array.from({ length: 4 }, newToken);
  const [host = '', guest = '', data = '', broken = ''] = tokens;
  for (const [address, status] of [
    [`/h/${host}`, 200],
    [`/r/${guest}/`, 200],
    [`/h/${data}/__data.json?x=${data}`, 200],
    // The app does not answer, which Caddy logs in another place.
    [`/h/${broken}?broken=yes`, 502],
    ['/e/visible', 200]
  ] as const) {
    expect((await request(port, { path: address })).status).toBe(status);
  }
  await waitFor('the log is complete', async () =>
    (await docker(['logs', id])).includes('visible')
  );
  const log = await docker(['logs', id]);
  for (const token of tokens) expect(log.includes(token)).toBe(false);
  // Proves that both kinds of entries exist.
  const entries = log.split('\n').filter((line) => line.includes('"uri":"/h/-"'));
  expect(entries.some((line) => line.includes('http.log.access'))).toBe(true);
  expect(entries.some((line) => line.includes('http.log.error'))).toBe(true);
});
