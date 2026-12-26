import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { isPublicId } from '#lib/server/db/events.ts';
import { listGuests } from '#lib/server/db/guests.ts';
import { changeHostedEvent } from '#lib/server/db/host-links.ts';
import { changeResponse, createResponse, type ResponseInput } from '#lib/server/db/responses.ts';
import { event } from '#lib/server/db/schema.ts';
import { dateState, eventState } from '#lib/server/event-state.ts';

/** What an adult responds who comes alone. */
export const newResponseInput = (values: Partial<ResponseInput> = {}): ResponseInput => ({
  guestName: 'Ada',
  isChild: false,
  status: 'yes',
  note: null,
  companionAdults: 0,
  companionChildren: 0,
  adultNames: [],
  childNames: [],
  answers: {},
  ...values
});

/** What the host sees of all responses that guests have sent, the oldest one first. */
export async function listResponses(db: NodePgDatabase, eventId: string) {
  const guests = await listGuests(db, eventId);
  return guests.map(({ id, decidedAt, addedByHost, unconfirmed, ...rest }) => {
    if (typeof unconfirmed !== 'boolean') throw new Error('This needs a yes or a no');
    if (!id || !decidedAt || addedByHost) throw new Error('This is no response of a guest');
    return rest;
  });
}

/** What a form for this event contains when somebody opens it now. Empty when there is none. */
export async function statesOf(db: NodePgDatabase, publicId: string) {
  if (!isPublicId(publicId)) return { date: '', event: '' };
  const [found] = await db.select().from(event).where(eq(event.publicId, publicId));
  return { date: found ? dateState(found) : '', event: found ? eventState(found) : '' };
}

/** `createResponse` with a form that a guest has opened a moment ago. */
export const respondTo = async (
  db: NodePgDatabase,
  publicId: string,
  token: string,
  input: ResponseInput
) => createResponse(db, publicId, token, input, (await statesOf(db, publicId)).date);

/** The same for `changeResponse`. */
export const respondAgain = async (
  db: NodePgDatabase,
  publicId: string,
  token: string,
  id: string,
  input: ResponseInput,
  state?: string
) => changeResponse(db, publicId, token, id, input, (await statesOf(db, publicId)).date, state);

/** The same for `changeHostedEvent`. */
export const changeAsHost = async (
  db: NodePgDatabase,
  publicId: string,
  token: string,
  input: Parameters<typeof changeHostedEvent>[3],
  of: 'draft' | 'published',
  retentionDays: number
) => {
  const { event: state } = await statesOf(db, publicId);
  return changeHostedEvent(db, publicId, token, input, of, state, retentionDays);
};

/** Adds the hidden fields that the page of this address contains when somebody opens it now. */
export async function withStates(
  db: NodePgDatabase,
  address: string,
  fields: Record<string, string>
): Promise<Record<string, string>> {
  const { date, event } = await statesOf(db, /^\/e\/([\w-]+)/.exec(address)?.[1] ?? '');
  return { ...(date && { date_state: date }), ...(event && { event_state: event }), ...fields };
}
