import type { ServerInit } from '@sveltejs/kit/hooks';
import { readConfig } from '#lib/server/config.ts';
import { migrateDatabase } from '#lib/server/db/migrate.ts';

/** Runs before the server accepts requests. An error here keeps the app from starting. */
export const init: ServerInit = async () => {
  await migrateDatabase(readConfig().databaseUrl);
};
