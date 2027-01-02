import { redirect, type RequestEvent } from '@sveltejs/kit';
import { rememberToken } from './access.ts';
import { getDatabase } from './db/client.ts';
import { findHostLink } from './db/host-links.ts';
import { isUuid } from '#lib/uuid.ts';
import { isToken } from './token.ts';

// After going back from the preview, browsers ask for the empty form again. So every form has an
// ID of its own in its address, and the browser remembers for which ones it has stored a draft.
// The ID gives no rights. The tokens are in the cookie, and are checked in the database again.

export const DRAFT_COOKIE = 'draft_form';
// Every entry has 80 characters, so the cookie stays far below the 4096 that browsers accept.
const MAX_FORMS = 5;
const SEPARATOR = '~';

const formId = ({ url }: RequestEvent) => {
  const id = url.searchParams.get('form') ?? '';
  return isUuid(id) ? id : undefined;
};

/** The address of the form that this request is about, without anything else that stands in it. */
export function formAddress(event: RequestEvent): string {
  const id = formId(event);
  return id ? `/new?form=${id}` : '/new';
}

/** The forms in the cookie, newest first. Ignores everything that this app has not written. */
function readForms({ cookies }: RequestEvent): { id: string; token: string }[] {
  const entries = (cookies.get(DRAFT_COOKIE) ?? '').split(SEPARATOR, MAX_FORMS);
  return entries.flatMap((entry) => {
    const [id = '', token, ...more] = entry.split('.');
    return isUuid(id) && isToken(token) && more.length === 0 ? [{ id, token }] : [];
  });
}

/** Leads to the event that this form has already created, or to a form with an ID of its own. */
export async function continueForm(event: RequestEvent): Promise<void> {
  const id = formId(event);
  if (!id) redirect(303, `/new?form=${crypto.randomUUID()}`);
  const token = readForms(event).find((form) => form.id === id)?.token;
  if (!token) return;
  const stored = await findHostLink(getDatabase(), token);
  if (!stored) return;
  rememberToken(event, 'host', token, stored);
  // Once the event is published, the page of the host is the right one.
  redirect(303, `/e/${stored.publicId}/host${stored.status === 'draft' ? '/edit' : ''}`);
}

/** Remembers the draft of this form until the browser closes, together with the four before it. */
export function rememberForm(event: RequestEvent, token: string): void {
  const id = formId(event);
  if (!id) return;
  const others = readForms(event).filter((form) => form.id !== id);
  const forms = [{ id, token }, ...others].slice(0, MAX_FORMS);
  event.cookies.set(DRAFT_COOKIE, forms.map((form) => `${form.id}.${form.token}`).join(SEPARATOR), {
    path: '/new',
    httpOnly: true,
    sameSite: 'lax',
    secure: event.url.protocol === 'https:'
  });
}
