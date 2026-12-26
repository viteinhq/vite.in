import { setTimeout as sleep } from 'node:timers/promises';
import { drizzle } from 'drizzle-orm/node-postgres';
import { PgBoss, type ConstructorOptions } from 'pg-boss';
import { openJobPool } from './db/client.ts';
import { deleteExpiredEvents } from './db/expired-events.ts';
import { deleteFiles } from './db/file-deletion.ts';
import { describeDatabaseError } from './db/migrate.ts';

// Jobs never contain data about events or guests, because pg-boss keeps a history of its own.

const DELETION = 'delete-expired-events';
/** Every day at 03:17 UTC, by the clock of Postgres. */
const DAILY = '17 3 * * *';
/** How often the app looks for a job, in seconds. */
const POLLING_INTERVAL = 30;
/** For work on jobs that wait for others. This app has none, so once an hour is enough. */
const UNUSED = 60 * 60;
/** The longest pause between two attempts to reach pg-boss, in seconds. */
const MAX_PAUSE = 60;

let startDeletion = () => {};

/** Deletes the files of a picture that is gone, without waiting for it. */
export const deleteFilesSoon = (): void => startDeletion();

/**
 * Deletes expired events and files that are no longer needed, now and every day. Returns at once:
 * neither the start of the app nor its answers wait for it, and no error of it ends the app.
 */
export function startJobs(databaseUrl: string, dataDir: string): void {
  const { pool, close } = openJobPool(databaseUrl);
  const stopping = new AbortController();
  const { signal } = stopping;

  const background = drizzle({ client: pool });

  let cleaning: Promise<void> | undefined;
  let again = false;
  const deleteUntilDone = async () => {
    do {
      again = false;
      await deleteFiles(background, dataDir, signal);
    } while (again && !signal.aborted);
    cleaning = undefined;
  };
  /** A run that is on its way may already have read the list, so it then looks once more. */
  const cleanFiles = (): Promise<void> => {
    again = true;
    return (cleaning ??= deleteUntilDone());
  };
  startDeletion = () => void cleanFiles();

  let running: Promise<void> | undefined;
  /** The run at the start and the daily one never overlap within one app. */
  const deleteExpired = () =>
    (running ??= deleteExpiredEvents(background, signal)
      .then(cleanFiles)
      .finally(() => {
        running = undefined;
      }));

  const db: ConstructorOptions['db'] = {
    executeSql: (text, values) => pool.query(text, values)
  };
  // The list of instances would only repeat what the operator knows.
  const boss = new PgBoss({ db, registerInstance: false, flowIntervalSeconds: UNUSED });
  const report = (error: unknown) => {
    if (!signal.aborted) console.error(`A background job failed (${describeDatabaseError(error)})`);
  };
  boss.on('error', report);

  /** Safe to repeat, also while another container does the same. */
  const plan = async () => {
    await boss.start();
    // The next run does the same work, so a failed one is not repeated.
    await boss.createQueue(DELETION, { retryLimit: 0 });
    // By default, pg-boss leaves out what was due while no app was running.
    await boss.schedule(DELETION, DAILY, null, { missed: 'once' });
    await boss.work(DELETION, { pollingIntervalSeconds: POLLING_INTERVAL }, deleteExpired);
  };
  const planUntilDone = async () => {
    for (let pause = 1; !signal.aborted; pause = Math.min(2 * pause, MAX_PAUSE)) {
      try {
        await plan();
        return;
      } catch (error) {
        report(error);
        await sleep(pause * 1000, undefined, { signal }).catch(() => {});
      }
    }
  };

  const stop = async () => {
    stopping.abort();
    await close(() => boss.stop({ graceful: false }).catch(() => {}));
  };
  // The Node adapter sends this after SIGTERM, once every running request is answered.
  process.once('sveltekit:shutdown', () => void stop());

  void deleteExpired();
  void planUntilDone();
}
