import { isToken } from './token.ts';

// The value of a cookie is the token of a secret link, when it was set and when it ends, both in
// seconds. Visitors can change the times, so these only decide about a renewal, never about access.

const DAY = 24 * 60 * 60;
/** So that a page which loads slowly rarely brings back an earlier cookie of the same device. */
const RENEW_AFTER = DAY;
/** So that a visit shortly before the end still follows an event that was postponed. */
const RENEW_BEFORE_END = 2 * DAY;
/** Browsers do not keep cookies any longer. */
const MAX_AGE = 400 * DAY;
/** So that rounding never makes a renewal due. */
const TOLERANCE = 60;

/** The cookie ends when the data of the event is deleted. */
export function writeCookie(token: string, deleteAfter: Date): { value: string; maxAge: number } {
  const now = Math.floor(Date.now() / 1000);
  const maxAge = Math.min(Math.floor(deleteAfter.getTime() / 1000) - now, MAX_AGE);
  return { value: `${token}.${now}.${now + maxAge}`, maxAge };
}

/** Undefined without a token. Times that are missing or cannot be right make a renewal due. */
export function readCookie(value: string | undefined) {
  const token = value?.split('.', 1)[0];
  if (!isToken(token)) return undefined;
  const times = /^\.(\d{1,12})\.(\d{1,12})$/.exec(value?.slice(token.length) ?? '');
  const [set, end] = [Number(times?.[1]), Number(times?.[2])];
  /** Also true when the event has been postponed since, so that nobody loses access by that. */
  const isDue = (deleteAfter: Date) => {
    const now = Date.now() / 1000;
    const isFresh = set <= now && now - set < RENEW_AFTER && end - now >= RENEW_BEFORE_END;
    const possibleEnd = Math.min(deleteAfter.getTime() / 1000, set + MAX_AGE);
    return !isFresh || possibleEnd > end + TOLERANCE;
  };
  return { token, isDue };
}
