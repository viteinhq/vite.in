import { countPeople } from '#lib/response.ts';
import { requireHost } from '#lib/server/access.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { listResponses } from '#lib/server/db/host-links.ts';
import { eventFacts } from '#lib/server/event-facts.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const { token, hosted } = await requireHost(event, publicId);
  const responses = await listResponses(getDatabase(), hosted.id);
  const { origin } = event.url;
  return {
    facts: eventFacts(hosted, event.locals.locale),
    responses,
    totals: countPeople(responses),
    invitation: `${origin}/e/${publicId}`,
    /** Only for this host. The database does not know it. */
    link: `${origin}/h/${token}`
  };
};
