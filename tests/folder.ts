import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll } from 'vitest';

/** A folder for `DATA_DIR` that disappears after the tests. */
export function useFolder(): { path: string; files: () => string[] } {
  const folder = mkdtempSync(path.join(tmpdir(), 'vitein-data-'));
  afterAll(() => rmSync(folder, { recursive: true, force: true }));
  return { path: folder, files: () => readdirSync(folder).sort() };
}
