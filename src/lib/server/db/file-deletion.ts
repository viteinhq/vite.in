import { and, eq, lte, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { deleteStoredFile, folderProblem } from '../picture-files.ts';
import { describeDatabaseError } from './migrate.ts';
import { fileDeletion } from './schema.ts';

/** The clock of Postgres decides, as everywhere else. */
const isDue = lte(fileDeletion.notBefore, sql`now()`);

/** Returns the code of the problem, if the file could not be deleted. */
async function deleteFile(db: NodePgDatabase, folder: string, fileName: string) {
  const isThisOne = and(eq(fileDeletion.fileName, fileName), isDue);
  return db.transaction(async (tx) => {
    // While the entry is locked, no upload can take the file into use. Others do not wait for it.
    const [entry] = await tx
      .select({ fileName: fileDeletion.fileName })
      .from(fileDeletion)
      .where(isThisOne)
      .for('update', { skipLocked: true });
    if (!entry) return 'skipped';
    // First the file, then its entry. If the app ends in between, the next run finds no file.
    const problem = await deleteStoredFile(folder, fileName);
    if (!problem) await tx.delete(fileDeletion).where(isThisOne);
    return problem;
  });
}

/**
 * Deletes all files on the list whose time has come. Never throws. The log only learns how many
 * there were. What cannot be deleted stays on the list for the next run and does not keep others.
 */
export async function deleteFiles(
  db: NodePgDatabase,
  folder: string,
  signal?: AbortSignal
): Promise<void> {
  try {
    const due = await db
      .select({ fileName: fileDeletion.fileName })
      .from(fileDeletion)
      .where(isDue);
    if (due.length === 0) return;
    // In a folder that does not exist, every file would seem to be gone.
    let problem = await folderProblem(folder);
    let left = problem ? due.length : 0;
    let deleted = 0;
    for (const { fileName } of problem ? [] : due) {
      if (signal?.aborted) return;
      const result = await deleteFile(db, folder, fileName);
      if (!result) deleted++;
      if (!result || result === 'skipped') continue;
      problem ??= result;
      left++;
    }
    if (left > 0) console.error(`Files that could not be deleted: ${left} (code ${problem})`);
    if (deleted > 0) console.log(`Files deleted: ${deleted}`);
  } catch (error) {
    // The app closes its connections when it stops. The next start continues.
    if (signal?.aborted) return;
    console.error(`The files to delete could not be read (${describeDatabaseError(error)})`);
  }
}
