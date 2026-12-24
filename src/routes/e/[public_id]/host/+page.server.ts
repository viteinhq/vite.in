import { redirect } from '@sveltejs/kit';
import { eventFacts } from '#lib/event-facts.ts';
import { countPeople } from '#lib/response.ts';
import { requireHost } from '#lib/server/access.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { listResponses } from '#lib/server/db/host-links.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const { token, hosted } = await requireHost(event, publicId);
  if (hosted.status === 'draft') redirect(303, `/e/${publicId}/host/preview`);
  const responses = await listResponses(getDatabase(), hosted.id);
  const { origin } = event.url;
  return {
    facts: eventFacts(hosted, event.locals.locale),
    editable: hosted.editable,
    responses,
    totals: countPeople(responses),
    invitation: `${origin}/e/${publicId}`,
    /** Only for this host. The database does not know it. */
    link: `${origin}/h/${token}`
  };
};
