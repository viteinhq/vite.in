import { isToken } from './token.ts';

// The value of a cookie is the token of a secret link, when it was set and when it ends, both in
// seconds. Visitors can change the times, so these only decide about a renewal, never about access.

const DAY = 24 * 60 * 60;
/** So that a page which loads slowly rarely brings back an earlier cookie of the same device. */
const RENEW_AFTER = DAY;
/** So that a visit shortly before the end still follows an event that was postponed. */
const RENEW_BEFORE_END = 2 * DAY;

export function writeCookie(token: string, maxAge: number): string {
  const now = Math.floor(Date.now() / 1000);
  return `${token}.${now}.${now + maxAge}`;
}

/** Undefined without a token. Times that are missing or cannot be right make a renewal due. */
export function readCookie(value: string | undefined) {
  const token = value?.split('.', 1)[0];
  if (!isToken(token)) return undefined;
  const [, set, end] = /^\.(\d{1,12})\.(\d{1,12})$/.exec(value?.slice(token.length) ?? '') ?? [];
  const now = Date.now() / 1000;
  const isFresh =
    Number(set) <= now && now - Number(set) < RENEW_AFTER && Number(end) - now >= RENEW_BEFORE_END;
  return { token, isDue: !isFresh };
}
