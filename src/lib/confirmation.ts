import type { ResponseStatus } from './response-rules.ts';

// Whether a guest has agreed to the date as it is now. Nobody stores that: it follows from what has
// happened last. `isUnconfirmed` in `server/db/events.ts` says the same for queries.

export interface Changes {
  /** When the start has last moved. */
  rescheduledAt: Date | null;
  /** When the host has last taken back a cancellation. */
  reinstatedAt: Date | null;
}

/** What guests are asked about: another date, or that the event takes place after all. */
export type Reason = 'moved' | 'reinstated';

/** The later of both decides. */
export function lastChange({ rescheduledAt, reinstatedAt }: Changes) {
  if (!rescheduledAt && !reinstatedAt) return undefined;
  const [moved, reinstated] = [rescheduledAt?.getTime() ?? 0, reinstatedAt?.getTime() ?? 0];
  return moved > reinstated
    ? { reason: 'moved' as const, at: moved }
    : { reason: 'reinstated' as const, at: reinstated };
}

/** Whoever does not come has nothing to confirm. */
export function isUnconfirmed(
  { status, confirmedAt }: { status: ResponseStatus; confirmedAt: Date },
  changes: Changes
): boolean {
  const last = lastChange(changes);
  return status !== 'no' && last !== undefined && confirmedAt.getTime() <= last.at;
}

/**
 * The start has moved since a guest has last agreed to it, so an entry in their calendar is outdated.
 * A cancellation that was taken back moves nothing, also when it is what the guest is asked about.
 */
export const isDateOutdated = (
  confirmedAt: Date,
  { rescheduledAt }: Pick<Changes, 'rescheduledAt'>
): boolean => rescheduledAt !== null && confirmedAt.getTime() <= rescheduledAt.getTime();
