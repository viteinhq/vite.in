import { readConfig } from './config.ts';
import { getDatabase } from './db/client.ts';
import { copyEvent, findPictureKey, type CopyInput } from './db/copies.ts';
import type { Right } from './db/host-links.ts';
import { announceFiles, dropFiles } from './db/pictures.ts';
import { deleteFilesSoon } from './jobs.ts';
import {
  copyFiles,
  fileNamesOf,
  folderProblem,
  newStorageKey,
  reportStorage
} from './picture-files.ts';

/** How often the files are copied when the host replaces the picture at the same time. */
const ATTEMPTS = 3;

/** Copies the files of a picture as they are. False when that is not possible. */
async function copyPicture(storageKey: string, fileNames: string[]): Promise<boolean> {
  const { dataDir } = readConfig();
  const unusable = await folderProblem(dataDir);
  if (unusable) {
    reportStorage(unusable);
    return false;
  }
  await announceFiles(getDatabase(), fileNames);
  const files = fileNamesOf(storageKey).map((from, index) => ({
    from,
    to: fileNames[index] ?? ''
  }));
  const problem = await copyFiles(dataDir, files);
  // A picture without its files says nothing about the folder, for example after a backup.
  if (problem !== 'gone') reportStorage(problem);
  return !problem;
}

/**
 * Creates a draft from an event of the host. The files of its picture come first, because nothing in
 * the transaction may reach beyond the database. Without them, the draft has no picture. Those that
 * nothing uses in the end are deleted at once.
 *
 * `created`, or `taken` when the same form has done it before. `closed` when the event cannot be
 * copied, undefined without the right to it.
 */
export async function copyHostedEvent(
  eventId: string,
  right: Right,
  input: CopyInput
): Promise<'created' | 'taken' | 'closed' | undefined> {
  const db = getDatabase();
  for (let attempt = 1; ; attempt++) {
    const of = await findPictureKey(db, eventId);
    const storageKey = newStorageKey();
    const fileNames = fileNamesOf(storageKey);
    let isUsed = false;
    try {
      const files =
        of !== undefined && (await copyPicture(of, fileNames))
          ? { storageKey, fileNames }
          : undefined;
      const result = await copyEvent(db, right, input, {
        ...{ of, files },
        canRetry: attempt < ATTEMPTS
      });
      if (result === 'replaced') continue;
      if (typeof result !== 'object') return result;
      isUsed = result.usesFiles;
      return 'created';
    } finally {
      if (of !== undefined && !isUsed) {
        // If this fails, too, the entries become due by themselves.
        await dropFiles(db, fileNames).catch(() => {});
        deleteFilesSoon();
      }
    }
  }
}
