import { error, type RequestEvent } from '@sveltejs/kit';
import { readCookie, writeCookie } from './access-cookie.ts';
import { getDatabase } from './db/client.ts';
import { findHostedEvent, findHostLink } from './db/host-links.ts';
import { findOwnResponse, findResponseLink } from './db/responses.ts';

// A secret link leaves its token in a cookie. Every request checks the token in the database again.

const COOKIES = { host: 'host_token', guest: 'response_token' } as const;
type Role = keyof typeof COOKIES;

interface Target {
  publicId: string;
  deleteAfter: Date;
}

/** Remembers the token for the pages of this one event, until its data is deleted. */
export function rememberToken(
  { cookies, url }: RequestEvent,
  role: Role,
  token: string,
  { publicId, deleteAfter }: Target
): void {
  const { value, maxAge } = writeCookie(token, deleteAfter);
  cookies.set(COOKIES[role], value, {
    path: `/e/${publicId}`,
    maxAge,
    httpOnly: true,
    sameSite: 'lax',
    // Browsers ignore such a cookie when the page itself comes without https.
    secure: url.protocol === 'https:'
  });
}

/** Reads the cookie of a visitor. A form never renews it, also not when it is rejected. */
function read({ cookies, request }: RequestEvent, role: Role) {
  const cookie = readCookie(cookies.get(COOKIES[role]));
  return (
    cookie && {
      token: cookie.token,
      isDue: (deleteAfter: Date) => request.method !== 'POST' && cookie.isDue(deleteAfter)
    }
  );
}

/** Returns the event if the visitor may manage it. Otherwise the request ends with status 404. */
export async function requireHost(event: RequestEvent, publicId: string) {
  const cookie = read(event, 'host');
  const hosted = cookie && (await findHostedEvent(getDatabase(), publicId, cookie.token));
  if (!hosted) error(404);
  if (cookie.isDue(hosted.deleteAfter)) rememberToken(event, 'host', cookie.token, hosted);
  return hosted;
}

/** Returns the response of the visitor. Otherwise the request ends with status 404. */
export async function requireResponse(event: RequestEvent, publicId: string) {
  const cookie = read(event, 'guest');
  const response = cookie && (await findOwnResponse(getDatabase(), publicId, cookie.token));
  if (!response) error(404);
  const { token, isDue } = cookie;
  const { deleteAfter } = response;
  if (isDue(deleteAfter)) rememberToken(event, 'guest', token, { publicId, deleteAfter });
  return { token, response };
}

/** Renews the cookies of a visitor on the page that everybody may see. */
export async function renewAccess(
  event: RequestEvent,
  { publicId, deleteAfter }: Target
): Promise<void> {
  const find = { host: findHostLink, guest: findResponseLink };
  for (const role of ['host', 'guest'] as const) {
    const cookie = read(event, role);
    if (!cookie?.isDue(deleteAfter)) continue;
    const target = await find[role](getDatabase(), cookie.token);
    if (target?.publicId === publicId) rememberToken(event, role, cookie.token, target);
  }
}
