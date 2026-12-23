import type { RequestEvent } from '@sveltejs/kit';
import { getDatabase } from '#lib/server/db/client.ts';
import { createEvent } from '#lib/server/db/events.ts';

/**
 * Violates a rule of the database, whose error then contains the whole row.
 * With `?unawaited`, nobody waits for the promise that fails.
 */
export const GET = async ({ url }: RequestEvent) => {
  const created = createEvent(
    getDatabase(),
    {
      title: 'Secret title',
      theme: 'plain',
      locale: 'de',
      startsAt: new Date('2027-06-12T16:00:00Z'),
      timezone: 'Europe/Zurich',
      hostName: 'Secret host',
      address: 'Secret address',
      maxCompanions: 11
    },
    30
  );
  if (!url.searchParams.has('unawaited')) await created;
  return new Response('created');
};
