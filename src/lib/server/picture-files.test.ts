import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { useFolder } from '../../../tests/pictures.ts';
import {
  deleteStoredFile,
  fileNamesOf,
  folderProblem,
  newStorageKey,
  readStoredFile,
  reportStorage,
  writeFiles
} from './picture-files.ts';

const { path: folder } = useFolder();
const content = new Uint8Array([1, 2, 3]);
const newName = () => fileNamesOf(newStorageKey())[0] ?? '';
afterEach(() => void vi.restoreAllMocks());

test('writes, reads and deletes the files of a picture', async () => {
  const names = fileNamesOf(newStorageKey());
  expect(names).toHaveLength(2);
  expect(
    await writeFiles(
      folder,
      names.map((fileName) => ({ fileName, content }))
    )
  ).toBeUndefined();
  for (const name of names) {
    expect(await readStoredFile(folder, name)).toEqual(content);
    // Only the app itself needs them.
    expect(statSync(path.join(folder, name)).mode & 0o777).toBe(0o600);
    expect(await deleteStoredFile(folder, name)).toBeUndefined();
    // Already gone, which is fine.
    expect(await deleteStoredFile(folder, name)).toBeUndefined();
    expect(await readStoredFile(folder, name)).toBeUndefined();
  }
});

test.each([
  ...['', '.', '..', '../secret', '/etc/passwd', 'a.webp'],
  ...[`../${'a'.repeat(32)}-800.webp`, `${'a'.repeat(32)}-801.webp`, `${'A'.repeat(32)}-800.webp`],
  ...[
    `${'a'.repeat(32)}-800.webp\n`,
    `${'a'.repeat(32)}-800.webp/..`,
    `${'a'.repeat(32)}-800.webp\0`
  ]
])('touches nothing for a name that is not one of its own: %j', async (name) => {
  const secret = path.join(folder, '..', 'secret');
  expect(await writeFiles(folder, [{ fileName: name, content }])).toBe('unknown');
  expect(await readStoredFile(folder, name)).toBeUndefined();
  expect(await deleteStoredFile(folder, name)).toBe('unknown');
  expect(() => statSync(secret)).toThrow();
  expect(readdirSync(folder)).toEqual([]);
});

test('never writes over a file and never follows a link', async () => {
  const [existing, link] = [newName(), newName()];
  const target = path.join(folder, 'target');
  writeFileSync(target, 'secret');
  writeFileSync(path.join(folder, existing), 'old');
  symlinkSync(target, path.join(folder, link));
  for (const fileName of [existing, link]) {
    expect(await writeFiles(folder, [{ fileName, content }])).toBe('EEXIST');
  }
  expect(await readStoredFile(folder, link)).toBeUndefined();
  expect(await deleteStoredFile(folder, link)).toBeUndefined();
  expect(readFileSync(target, 'utf8')).toBe('secret');
});

test('knows whether it can use the folder', async () => {
  const [locked, file] = [path.join(folder, 'locked'), path.join(folder, 'file')];
  mkdirSync(locked);
  writeFileSync(file, '');
  expect(await folderProblem(folder)).toBeUndefined();
  expect(await folderProblem(path.join(folder, 'missing'))).toBe('ENOENT');
  expect(await folderProblem(file)).toBe('ENOTDIR');
  chmodSync(locked, 0o500);
  expect(await folderProblem(locked)).toBe('EACCES');
  expect(await writeFiles(locked, [{ fileName: newName(), content }])).toBe('EACCES');
  chmodSync(locked, 0o700);
  expect(await folderProblem(locked)).toBeUndefined();
});

test('reports a problem once, until it changes or is over', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const problem of ['EACCES', 'EACCES', 'ENOSPC', undefined, 'ENOSPC']) reportStorage(problem);
  reportStorage(undefined);
  expect(log.mock.calls.map(([text]) => /\(code (\w+)\)$/.exec(String(text))?.[1])).toEqual([
    ...['EACCES', 'ENOSPC', 'ENOSPC']
  ]);
});
