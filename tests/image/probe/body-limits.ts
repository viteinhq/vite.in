/** Takes the place of `src/lib/server/body-limits.ts`. */
export const BODY_LIMIT = 64 * 1024;
export const MAX_FIELDS = 100;
export const LARGER_BODY_LIMITS: Partial<Record<string, number>> = { '/probe': Infinity };
