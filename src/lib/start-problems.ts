import type { EventProblems } from './event.ts';
import { m } from './paraglide/messages.js';

/** What a form says about a start that it cannot accept. */
export const startProblems: Record<NonNullable<EventProblems['start']>, () => string> = {
  missing: m.new_start_missing,
  skipped: m.new_time_skipped,
  past: m.new_start_past,
  late: m.new_start_late
};
