import type { RouteId } from '$app/types';

/**
 * The largest body of a request in bytes. The longest response needs about 7,000: every character
 * as an emoji, which a form sends as twelve bytes. Reading any form of this size takes at most some tens of milliseconds.
 */
export const BODY_LIMIT = 64 * 1024;

/**
 * The texts of an event need about 58,000 bytes, again with every character as an emoji. The double
 * also leaves room for a text that is up to twice as long as allowed, so that it can come back with
 * its problem instead of getting lost.
 */
const EVENT_BODY_LIMIT = 128 * 1024;

/** Only for routes that need more. `BODY_SIZE_LIMIT` still applies. */
export const LARGER_BODY_LIMITS: Partial<Record<RouteId, number>> = {
  '/new': EVENT_BODY_LIMIT,
  '/e/[public_id]/host/edit': EVENT_BODY_LIMIT
};
