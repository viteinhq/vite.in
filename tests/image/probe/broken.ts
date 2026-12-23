import { getDatabase } from '#lib/server/db/client.ts';
import { createEvent } from '#lib/server/db/events.ts';

/** Violates a rule of the database, whose error then contains the whole row. */
export const GET = async () => {
  await createEvent(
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
  return new Response('created');
};
