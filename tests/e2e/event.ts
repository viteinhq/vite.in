import type { Page } from '@playwright/test';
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

/** Creates an event without its form, so that a test can choose every value. */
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

/** Shows the field when it is in an area that is still closed. Without scripts, all are open. */
export async function reveal(page: Page, name: string): Promise<void> {
  const field = page.locator(`:is(input:not([type=hidden]), select, textarea)[name=${name}]`);
  if (await field.isVisible()) return;
  await page.locator('details').filter({ has: field }).locator('summary').click();
}

/** The rows that show responses, for host and guest. The totals above them are another list. */
export const responses = (page: Page) =>
  page.getByRole('listitem').filter({ has: page.locator('strong') });

/** Lets the event begin an hour ago. */
export async function start(invitation: string): Promise<void> {
  const pool = new Pool({ connectionString: databaseUrl() });
  try {
    await pool.query(
      "update event set starts_at = now() - interval '1 hour' where public_id = $1",
      [invitation.slice('/e/'.length)]
    );
  } finally {
    await pool.end();
  }
}
