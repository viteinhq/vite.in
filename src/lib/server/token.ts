import { createHash, randomBytes } from 'node:crypto';

/** Creates the secret part of a link: 256 random bits, so that nobody can guess it. */
export const newToken = () => randomBytes(32).toString('base64url');

/** True for the format of `newToken`. */
export const isToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{43}$/.test(value);

/**
 * Only this hash is stored. A fast hash is enough, because a token is random.
 * For passwords it would be wrong.
 */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
