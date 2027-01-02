import { randomBytes } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { NewEvent } from '#lib/server/db/events.ts';
import { createEventWithHostLink } from '#lib/server/db/host-links.ts';
import { event } from '#lib/server/db/schema.ts';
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
    const invitation = `/e/${created.publicId}`;
    return { invitation, hostLink: `/h/${token}` };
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

/** Opens all responses the way a host does, with the link and one tap. */
export async function openGuests(page: Page, hostLink: string): Promise<void> {
  await page.goto(hostLink);
  await page.getByRole('link', { name: /^(Antworten ansehen|Show the responses)$/ }).click();
  await page.waitForURL(/\/host\/guests$/);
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

/** Lets the database refuse every change of this event, so that the app has a real error. */
export async function refuseChanges(invitation: string): Promise<void> {
  const publicId = invitation.slice('/e/'.length);
  if (!/^[\w-]+$/.test(publicId)) throw new Error('This is not an address of an event');
  const name = `refuse_${randomBytes(8).toString('hex')}`;
  const pool = new Pool({ connectionString: databaseUrl() });
  try {
    await pool.query(
      `create function ${name}() returns trigger language plpgsql
       as $$ begin raise exception 'The test refuses this change'; end $$;
       create trigger ${name} before update on event for each row
       when (old.public_id = '${publicId}') execute function ${name}()`
    );
  } finally {
    await pool.end();
  }
}

/** Changes an event past the app. */
export async function change(
  invitation: string,
  values: Partial<typeof event.$inferInsert>
): Promise<void> {
  const pool = new Pool({ connectionString: databaseUrl() });
  try {
    const isThisOne = eq(event.publicId, invitation.slice('/e/'.length));
    await drizzle({ client: pool }).update(event).set(values).where(isThisOne);
  } finally {
    await pool.end();
  }
}

/** What a row of the host says. The time and the links below it are left out. */
export async function expectRow(row: Locator, name: string, detail: string, status: string) {
  await expect(row.locator('strong')).toHaveText(name);
  await expect(row.locator('.detail')).toHaveText(detail ? [detail] : []);
  await expect(row.locator('.status')).toHaveText(status);
}
