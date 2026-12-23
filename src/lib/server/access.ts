import { error, type RequestEvent } from '@sveltejs/kit';
import { getDatabase } from './db/client.ts';
import { findHostedEvent, findHostLink } from './db/host-links.ts';
import { findOwnResponse, findResponseLink } from './db/responses.ts';
import { isToken } from './token.ts';

// A secret link leaves its token in a cookie. Every request checks the token in the database again.

const COOKIES = { host: 'host_token', guest: 'response_token' } as const;
type Role = keyof typeof COOKIES;

/** Browsers do not keep cookies any longer. */
const MAX_AGE = 400 * 24 * 60 * 60;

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
  const seconds = Math.floor((deleteAfter.getTime() - Date.now()) / 1000);
  cookies.set(COOKIES[role], token, {
    path: `/e/${publicId}`,
    maxAge: Math.min(seconds, MAX_AGE),
    httpOnly: true,
    sameSite: 'lax',
    // Browsers ignore such a cookie when the page itself comes without https.
    secure: url.protocol === 'https:'
  });
}

function readToken({ cookies }: RequestEvent, role: Role): string | undefined {
  const token = cookies.get(COOKIES[role]);
  return isToken(token) ? token : undefined;
}

/** Returns the event if the visitor may manage it. Otherwise the request ends with status 404. */
export async function requireHost(event: RequestEvent, publicId: string) {
  const token = readToken(event, 'host');
  const hosted = token && (await findHostedEvent(getDatabase(), publicId, token));
  if (!hosted) error(404);
  rememberToken(event, 'host', token, hosted);
  return hosted;
}

/** Returns the response of the visitor. Otherwise the request ends with status 404. */
export async function requireResponse(event: RequestEvent, publicId: string) {
  const token = readToken(event, 'guest');
  const response = token && (await findOwnResponse(getDatabase(), publicId, token));
  if (!response) error(404);
  rememberToken(event, 'guest', token, { publicId, deleteAfter: response.deleteAfter });
  return { token, response };
}

/** Renews the cookies of a visitor on the page that everybody may see. */
export async function renewAccess(event: RequestEvent, publicId: string): Promise<void> {
  const find = { host: findHostLink, guest: findResponseLink };
  for (const role of ['host', 'guest'] as const) {
    const token = readToken(event, role);
    const target = token && (await find[role](getDatabase(), token));
    if (target && target.publicId === publicId) rememberToken(event, role, token, target);
  }
}
