import { createHash } from 'node:crypto';
import type { Changes } from '#lib/confirmation.ts';
import type { EventInput } from './event-form.ts';

// Forms name the state of the event that they were opened for. So nobody agrees to a date without
// having seen it, and no host overwrites what somebody else has changed since. The values are no
// secrets and give no right to anything.

const digest = (values: unknown[]) =>
  createHash('sha256').update(JSON.stringify(values)).digest('base64url').slice(0, 22);

/** Another one with every new start, and whenever a cancellation is taken back. */
export const dateState = ({
  startsAt,
  rescheduledAt,
  reinstatedAt
}: Changes & { startsAt: Date }): string => digest([startsAt, rescheduledAt, reinstatedAt]);

/**
 * Another one with every change of something that the form of the host contains. Also when an
 * important change of a published event is taken back.
 */
export const eventState = (event: EventInput & { detailsChangedAt: Date | null }): string =>
  digest([
    ...[event.title, event.hostName, event.description, event.locale],
    ...[event.startsAt, event.endsAt, event.timezone, event.locationName, event.address],
    ...[event.maxCompanions, event.theme, event.themeVariant, event.highlight],
    ...[event.rsvpDate, event.silenceMeans, event.allowMaybe],
    event.detailsChangedAt
  ]);

const read = (form: FormData, name: string): string => {
  const value = form.get(name);
  // One that is missing or invalid belongs to no state, so it always counts as outdated.
  return typeof value === 'string' && /^[\w-]{22}$/.test(value) ? value : '';
};
export const readDateState = (form: FormData): string => read(form, 'date_state');
export const readEventState = (form: FormData): string => read(form, 'event_state');
