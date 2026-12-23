import { error, type RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { getDatabase } from '#lib/server/db/client.ts';
import { event } from '#lib/server/db/schema.ts';

export const load = async ({ params }: RequestEvent<{ public_id: string }>) => {
  const [found] = await getDatabase()
    .select({ title: event.title, startsAt: event.startsAt, timezone: event.timezone })
    .from(event)
    .where(eq(event.publicId, params.public_id));
  return found ?? error(404);
};
