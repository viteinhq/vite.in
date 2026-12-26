import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { listGuests } from '#lib/server/db/guests.ts';
import type { ResponseInput } from '#lib/server/db/responses.ts';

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
  return guests.map(({ id, decidedAt, addedByHost, ...rest }) => {
    if (!id || !decidedAt || addedByHost) throw new Error('This is no response of a guest');
    return rest;
  });
}
