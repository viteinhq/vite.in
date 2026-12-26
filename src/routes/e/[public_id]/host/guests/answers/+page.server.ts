import { redirect } from '@sveltejs/kit';
import { getDatabase } from '#lib/server/db/client.ts';
import { readWritten, summarizeAnswers } from '#lib/server/db/guests.ts';
import { pageNumber, requirePublished } from '#lib/server/host-page.ts';
import { isUuid } from '#lib/uuid.ts';
import type { PageServerLoad } from './$types';

/** Nothing here needs scripts, and without them the page does not contain everything twice. */
export const csr = false;

/** What guests have answered: all questions in short, or everything that was written to one. */
export const load: PageServerLoad = async (event) => {
  const { hosted, right } = await requirePublished(event);
  const id = event.url.searchParams.get('question');
  if (id === null) return { summaries: await summarizeAnswers(getDatabase(), hosted.id) };
  const written = isUuid(id)
    ? await readWritten(getDatabase(), hosted.id, id, pageNumber(event))
    : undefined;
  // Perhaps the host has deleted the question in the meantime.
  if (!written) redirect(303, `/e/${right.publicId}/host/guests/answers`);
  return { written };
};
