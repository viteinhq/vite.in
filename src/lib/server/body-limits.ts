import type { RouteId } from '$app/types';

/**
 * The largest body of a request in bytes. The longest response needs about 47,000: every character
 * as an emoji, which a form sends as twelve bytes. Together with `MAX_FIELDS`, this keeps the time to
 * answer a request with any form at about ten milliseconds, also with the larger limit below. The
 * time to read a form grows no faster than its size.
 */
export const BODY_LIMIT = 64 * 1024;

/** The most fields of a form, on every page. The largest form of the app has 20. */
export const MAX_FIELDS = 100;

/**
 * The texts of an event need about 59,000 bytes, again with every character as an emoji. The double
 * also leaves room for a text that is up to twice as long as allowed, so that it can come back with
 * its problem instead of getting lost.
 */
const EVENT_BODY_LIMIT = 128 * 1024;

/** Only for routes that need more. `BODY_SIZE_LIMIT` still applies. */
export const LARGER_BODY_LIMITS: Partial<Record<RouteId, number>> = {
  '/new': EVENT_BODY_LIMIT,
  '/e/[public_id]/host/edit': EVENT_BODY_LIMIT
};
