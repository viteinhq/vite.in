import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { access, open, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { PICTURE_WIDTHS, type PictureWidth } from '#lib/picture.ts';

// The only code that touches the folder of `DATA_DIR`. The app never lists the folder: it only
// knows the files that the database names. No error or log says which file or which event it was.

/** 128 random bits. In small letters, because some systems do not distinguish capital ones. */
export const newStorageKey = () => randomBytes(16).toString('hex');

export const fileNameOf = (storageKey: string, width: PictureWidth) =>
  `${storageKey}-${width}.webp`;
/** All files of a picture, in the order of `PICTURE_WIDTHS`. */
export const fileNamesOf = (storageKey: string) =>
  PICTURE_WIDTHS.map((width) => fileNameOf(storageKey, width));

/** The only file of a picture for chats. */
export const previewNameOf = (storageKey: string) => `${storageKey}-1200.jpg`;

const FILE_NAME = new RegExp(
  `^[\\da-f]{32}-(?:(?:${PICTURE_WIDTHS.join('|')})\\.webp|1200\\.jpg)$`
);

/** Every path comes from here, so no value of the database can lead out of the folder. */
function pathOf(folder: string, fileName: string): string | undefined {
  return FILE_NAME.test(fileName) ? path.join(folder, fileName) : undefined;
}

/** The part of an error of the file system that is safe to log. */
const codeOf = (error: unknown): string =>
  (Object(error) as NodeJS.ErrnoException).code ?? 'unknown';

/** Why the app cannot use the folder, as a code of the system. Undefined when it can. */
export async function folderProblem(folder: string): Promise<string | undefined> {
  try {
    if (!(await stat(folder)).isDirectory()) return 'ENOTDIR';
    await access(folder, constants.R_OK | constants.W_OK | constants.X_OK);
    return undefined;
  } catch (error) {
    return codeOf(error);
  }
}

let reported: string | undefined;

/** Tells the operator once why pictures cannot be stored, and again when the reason changes. */
export function reportStorage(problem: string | undefined): void {
  if (problem && problem !== reported) {
    console.error(`Pictures cannot be stored, see DATA_DIR in docs/betrieb.md (code ${problem})`);
  }
  reported = problem;
}

/** Makes sure that a power cut does not undo what has happened in the folder. */
async function syncFolder(folder: string): Promise<void> {
  try {
    await using handle = await open(folder, 'r');
    await handle.sync();
  } catch {
    // Some file systems cannot do this for a folder.
  }
}

/**
 * Writes the files of a picture, which must not exist yet. They are complete on the disk when this
 * returns, and nothing leads to them before that. Returns the code of the problem, if there is one.
 */
export async function writeFiles(
  folder: string,
  files: { fileName: string; content: Uint8Array }[]
): Promise<string | undefined> {
  const { O_WRONLY, O_CREAT, O_EXCL, O_NOFOLLOW } = constants;
  try {
    for (const { fileName, content } of files) {
      const file = pathOf(folder, fileName);
      if (!file) return 'unknown';
      await using handle = await open(file, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600);
      await handle.writeFile(content);
      await handle.sync();
    }
    await syncFolder(folder);
    return undefined;
  } catch (error) {
    return codeOf(error);
  }
}

/** A link in the folder leads nowhere. Undefined when there is no such file. */
async function openStored(file: string) {
  try {
    return await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    if (['ENOENT', 'ELOOP'].includes(codeOf(error))) return undefined;
    throw error;
  }
}

/**
 * Copies files as they are. Like those of `writeFiles`, the new ones must not exist yet and are
 * complete on the disk when this returns. `gone` when there is nothing to copy, and otherwise the
 * code of the problem, if there is one.
 */
export async function copyFiles(
  folder: string,
  files: { from: string; to: string }[]
): Promise<string | undefined> {
  const { O_WRONLY, O_CREAT, O_EXCL, O_NOFOLLOW } = constants;
  try {
    for (const { from, to } of files) {
      const [source, target] = [pathOf(folder, from), pathOf(folder, to)];
      if (!source || !target) return 'unknown';
      await using stored = await openStored(source);
      if (!stored) return 'gone';
      await using copy = await open(target, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600);
      // In pieces, so that it needs no memory for the whole file.
      await copy.writeFile(stored.createReadStream({ autoClose: false }));
      await copy.sync();
    }
    await syncFolder(folder);
    return undefined;
  } catch (error) {
    return codeOf(error);
  }
}

/** Undefined when there is no such file. */
export async function readStoredFile(
  folder: string,
  fileName: string
): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const file = pathOf(folder, fileName);
  if (!file) return undefined;
  await using handle = await openStored(file);
  return handle && new Uint8Array(await handle.readFile());
}

/** Returns the code of the problem. One that is already gone is none. */
export async function deleteStoredFile(
  folder: string,
  fileName: string
): Promise<string | undefined> {
  const file = pathOf(folder, fileName);
  if (!file) return 'unknown';
  try {
    await unlink(file);
    await syncFolder(folder);
  } catch (error) {
    const code = codeOf(error);
    return code === 'ENOENT' ? undefined : code;
  }
  return undefined;
}
