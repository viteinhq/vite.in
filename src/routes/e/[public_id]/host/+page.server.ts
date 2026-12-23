import { requireHost } from '#lib/server/access.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { listResponses } from '#lib/server/db/host-links.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const { id, title } = await requireHost(event, event.params.public_id);
  return { title, responses: await listResponses(getDatabase(), id) };
};
