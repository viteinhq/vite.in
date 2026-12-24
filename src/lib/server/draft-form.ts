import { redirect, type RequestEvent } from '@sveltejs/kit';
import { rememberToken } from './access.ts';
import { getDatabase } from './db/client.ts';
import { findHostLink } from './db/host-links.ts';
import { isToken } from './token.ts';

// After going back from the preview, browsers ask for the empty form again. So every form has an
// ID of its own in its address, and the browser remembers for which one it has stored a draft.
// The ID gives no rights. The token is in the cookie, and is checked in the database again.

const COOKIE = 'draft_form';
const ID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;

const formId = ({ url }: RequestEvent) => {
  const id = url.searchParams.get('form') ?? '';
  return ID.test(id) ? id : undefined;
};

/** Leads to the event that this form has already created, or to a form with an ID of its own. */
export async function continueForm(event: RequestEvent): Promise<void> {
  const id = formId(event);
  if (!id) redirect(303, `/new?form=${crypto.randomUUID()}`);
  const [storedId, token] = event.cookies.get(COOKIE)?.split('.') ?? [];
  if (storedId !== id || !isToken(token)) return;
  const stored = await findHostLink(getDatabase(), token);
  if (!stored) return;
  rememberToken(event, 'host', token, stored);
  // Once the event is published, the page of the host is the right one.
  redirect(303, `/e/${stored.publicId}/host${stored.status === 'draft' ? '/edit' : ''}`);
}

/** Remembers the draft of this form until the browser closes, and forgets the one before. */
export function rememberForm(event: RequestEvent, token: string): void {
  const id = formId(event);
  if (!id) return;
  event.cookies.set(COOKIE, `${id}.${token}`, {
    path: '/new',
    httpOnly: true,
    sameSite: 'lax',
    secure: event.url.protocol === 'https:'
  });
}
