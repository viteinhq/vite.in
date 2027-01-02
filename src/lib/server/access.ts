import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { readCookie, writeCookie } from './access-cookie.ts';
import { getDatabase } from './db/client.ts';
import { isPublicId } from './db/events.ts';
import { findHostedEvent, findHostLink } from './db/host-links.ts';
import { findPersonalLink } from './db/personal-links.ts';
import { findPersonal } from './db/personal-responses.ts';
import { findOwnResponse, findResponseLink } from './db/responses.ts';

// A secret link leaves its token in a cookie. Every request checks the token in the database again.

export const ACCESS_COOKIES = {
  ...{ host: 'host_token', guest: 'response_token' },
  /** The link of a household. It stands beside the other two, and the one opened last counts. */
  personal: 'personal_token'
} as const;
type Role = keyof typeof ACCESS_COOKIES;

interface Target {
  publicId: string;
  deleteAfter: Date;
}

/** The same for a cookie and for its removal. Otherwise, browsers may keep it. */
const rulesFor = (url: URL, publicId: string) => ({
  path: `/e/${publicId}`,
  httpOnly: true,
  sameSite: 'lax' as const,
  // Browsers ignore such a cookie when the page itself comes without https.
  secure: url.protocol === 'https:'
});

/** Remembers the token for the pages of this one event, until its data is deleted. */
export function rememberToken(
  { cookies, url }: RequestEvent,
  role: Role,
  token: string,
  { publicId, deleteAfter }: Target
): void {
  const { value, maxAge } = writeCookie(token, deleteAfter);
  cookies.set(ACCESS_COOKIES[role], value, {
    ...rulesFor(url, publicId),
    maxAge
  });
}

/** Reads the cookie of a visitor. A form never renews it, also not when it is rejected. */
function read({ cookies, request }: RequestEvent, role: Role) {
  const cookie = readCookie(cookies.get(ACCESS_COOKIES[role]));
  return (
    cookie && {
      token: cookie.token,
      isDue: (deleteAfter: Date) => request.method !== 'POST' && cookie.isDue(deleteAfter)
    }
  );
}

/** The token of a host, not checked yet. */
export const hostToken = (event: RequestEvent) => read(event, 'host')?.token;

/** The token of a guest, not checked yet. */
export const guestToken = (event: RequestEvent) => read(event, 'guest')?.token;

/** Whether the personal link that this visitor has opened still leads to this event. */
export async function hasPersonalLink(event: RequestEvent, publicId: string): Promise<boolean> {
  const cookie = read(event, 'personal');
  const target = cookie && (await findPersonalLink(getDatabase(), cookie.token));
  return target?.publicId === publicId;
}

/** Removes a cookie when what it leads to is deleted. */
export function forgetToken({ cookies, url }: RequestEvent, role: Role, publicId: string): void {
  cookies.delete(ACCESS_COOKIES[role], rulesFor(url, publicId));
}

/**
 * Returns the event and the token if the visitor may manage it. Otherwise the request ends with
 * status 404.
 */
export async function requireHost(event: RequestEvent, publicId: string) {
  const cookie = read(event, 'host');
  const hosted = cookie && (await findHostedEvent(getDatabase(), publicId, cookie.token));
  if (!hosted) error(404);
  if (cookie.isDue(hosted.deleteAfter)) rememberToken(event, 'host', cookie.token, hosted);
  return { token: cookie.token, hosted };
}

/** Returns the response of the visitor, its event and the token. Otherwise the request ends with status 404. */
export async function requireResponse(event: RequestEvent, publicId: string) {
  const cookie = read(event, 'guest');
  const found = cookie && (await findOwnResponse(getDatabase(), publicId, cookie.token));
  if (!found) error(404);
  const { token, isDue } = cookie;
  const { deleteAfter } = found.event;
  if (isDue(deleteAfter)) rememberToken(event, 'guest', token, { publicId, deleteAfter });
  return { token, ...found };
}

/**
 * Returns what the personal link of the visitor gives the right to, and its token. Without the right
 * to it, a visit leads to the invitation, and this does not look whether that exists. A form ends
 * with status 403 and an explanation, so it never becomes a response over the open link.
 */
export async function requirePersonal(event: RequestEvent, publicId: string) {
  const cookie = read(event, 'personal');
  const found = cookie && (await findPersonal(getDatabase(), publicId, cookie.token));
  if (!found) refusePersonal(event, publicId);
  const { deleteAfter } = found.event;
  if (cookie.isDue(deleteAfter)) {
    rememberToken(event, 'personal', cookie.token, { publicId, deleteAfter });
  }
  return { token: cookie.token, ...found };
}

/** Ends a request whose personal link gives no right, or no longer does. */
export function refusePersonal({ request }: RequestEvent, publicId: string): never {
  if (request.method === 'POST') error(403, { message: 'Forbidden', personal: 'ended' });
  // No event has such an address, and not all of them could stand in the answer.
  if (!isPublicId(publicId)) error(404);
  redirect(303, `/e/${publicId}`);
}

/** Renews the cookies of a visitor on the page that everybody may see. */
export async function renewAccess(
  event: RequestEvent,
  { publicId, deleteAfter }: Target
): Promise<void> {
  const find = { host: findHostLink, guest: findResponseLink, personal: findPersonalLink };
  for (const role of ['host', 'guest', 'personal'] as const) {
    const cookie = read(event, role);
    if (!cookie?.isDue(deleteAfter)) continue;
    const target = await find[role](getDatabase(), cookie.token);
    if (target?.publicId === publicId) rememberToken(event, role, cookie.token, target);
  }
}
