import { error, type RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { getDatabase } from '#lib/server/db/client.ts';
import { event } from '#lib/server/db/schema.ts';

export const load = async ({ params }: RequestEvent) => {
  const [found] = await getDatabase()
    .select({ title: event.title, startsAt: event.startsAt, timezone: event.timezone })
    .from(event)
    .where(eq(event.publicId, params.publicId ?? ''));
  return found ?? error(404);
};
