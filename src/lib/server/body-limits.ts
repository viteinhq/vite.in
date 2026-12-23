import type { RouteId } from '$app/types';

/**
 * The largest body of a request in bytes. The longest response needs about 7,000: every character
 * as an emoji, which a form sends as twelve bytes. The texts of an event would need about 58,000.
 * Reading any form of this size takes at most some tens of milliseconds.
 */
export const BODY_LIMIT = 64 * 1024;

/** Only for routes that need more, for example for files. `BODY_SIZE_LIMIT` still applies. */
export const LARGER_BODY_LIMITS: Partial<Record<RouteId, number>> = {};
