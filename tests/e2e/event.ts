import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { NewEvent } from '#lib/server/db/events.ts';
import { createEventWithHostLink } from '#lib/server/db/host-links.ts';
import { newToken } from '#lib/server/token.ts';

/** The database of the app under test, see playwright.config.ts. */
export function databaseUrl(): string {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error('The address of the database is missing');
  return url;
}

/** Creates an event the way a host will do it. The product has no page for that yet. */
export async function createEvent(values: Partial<NewEvent> = {}) {
  const pool = new Pool({ connectionString: databaseUrl() });
  try {
    const token = newToken();
    const created = await createEventWithHostLink(
      drizzle({ client: pool }),
      {
        title: 'Summer party',
        theme: 'plain',
        locale: 'en',
        startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        timezone: 'Europe/Zurich',
        hostName: 'Kim',
        status: 'published',
        ...values
      },
      token,
      30
    );
    if (!created) throw new Error('The event was not created');
    return { invitation: `/e/${created.publicId}`, hostLink: `/h/${token}` };
  } finally {
    await pool.end();
  }
}
