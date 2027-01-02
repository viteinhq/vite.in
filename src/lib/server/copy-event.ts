import { readConfig } from './config.ts';
import { getDatabase } from './db/client.ts';
import { copyEvent, findCopy, findPictureKey, type CopyInput } from './db/copies.ts';
import type { Right } from './db/host-links.ts';
import { announceFiles, dropFiles } from './db/pictures.ts';
import { deleteFilesSoon } from './jobs.ts';
import { PATIENCE } from './own-process.ts';
import {
  copyFiles,
  fileNamesOf,
  folderProblem,
  newStorageKey,
  reportStorage
} from './picture-files.ts';
import { createPlaces, type Leave } from './places.ts';

/** How often the files are copied when the host replaces the picture at the same time. */
const ATTEMPTS = 3;

/**
 * Copies whose picture is being written, until their transaction has ended. So however many forms
 * arrive at once, only this many have files that no event uses yet. All others wait.
 */
const places = createPlaces(4, PATIENCE);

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
 * One attempt, with the picture that the event has now. Without a place for it, nothing is written,
 * and a picture counts as one that is still to be copied.
 */
async function tryCopy(
  eventId: string,
  right: Right,
  input: CopyInput,
  { hasPlace, canRetry }: { hasPlace: boolean; canRetry: boolean }
): Promise<'created' | Exclude<Awaited<ReturnType<typeof copyEvent>>, object>> {
  const db = getDatabase();
  const of = hasPlace ? await findPictureKey(db, eventId) : undefined;
  const storageKey = newStorageKey();
  const fileNames = fileNamesOf(storageKey);
  let isUsed = false;
  try {
    const files =
      of !== undefined && (await copyPicture(of, fileNames))
        ? { storageKey, fileNames }
        : undefined;
    const result = await copyEvent(db, right, input, { of, files, canRetry });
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

/**
 * Creates a draft from an event of the host. The files of its picture come first, because nothing in
 * the transaction may reach beyond the database. Without them, or without a place for copying them
 * in time, the draft has no picture. Those that nothing uses in the end are deleted at once.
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
  let leave: Leave | undefined;
  try {
    for (let attempt = 1; ; attempt++) {
      let canRetry = attempt < ATTEMPTS;
      if (!leave && (await findPictureKey(db, eventId)) !== undefined) {
        // Like the rest of the copy, this does not depend on whether the visitor is still there.
        leave = await places.enter(new AbortController().signal);
        // The same form may have been faster in the meantime.
        if (await findCopy(db, input.token)) return 'taken';
        canRetry &&= leave !== undefined;
      }
      const hasPlace = leave !== undefined;
      const result = await tryCopy(eventId, right, input, { hasPlace, canRetry });
      if (result !== 'replaced') return result;
    }
  } finally {
    leave?.();
  }
}
