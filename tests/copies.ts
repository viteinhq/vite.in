import { hashToken, newToken } from '#lib/server/token.ts';
import { toLocal } from '#lib/event-time.ts';
import { inDays, type Party, type useParty } from './party.ts';

// The form that makes a new draft out of an event, sent without its page.

type Fields = Record<string, string>;

/** The fields of a start in this many days, at the place of the event. */
export const startIn = (days: number, timeZone = 'Europe/Zurich') => ({
  start_date: toLocal(inDays(days), timeZone).date,
  start_time: '18:00'
});

export function copiesOf(app: ReturnType<typeof useParty>) {
  const page = (party: Party) => `${party.address}/host/copy`;

  const send = (
    party: Party,
    fields: Fields = {},
    { token = newToken(), cookie = party.cookie }: { token?: string; cookie?: string } = {}
  ) => app.post(page(party), { token, ...startIn(300), ...fields }, cookie);

  /** The event that the token of a form manages. */
  const find = async (token: string): Promise<Party | undefined> => {
    const [found] = await app.query<{ id: string; publicId: string }>(
      `select event.id, public_id as "publicId" from event
       join host_link on event_id = event.id where token_hash = $1`,
      [hashToken(token)]
    );
    if (!found) return undefined;
    const { id, publicId } = found;
    return {
      ...{ id, publicId, address: `/e/${publicId}`, token, cookie: `host_token=${token}` },
      questions: await app.questionsOf({ id })
    };
  };

  /** Copies an event, and fails if that does not work. */
  const copy = async (party: Party, fields: Fields = {}) => {
    const token = newToken();
    const answer = await send(party, fields, { token });
    const created = await find(token);
    if (!created) throw new Error(`The event was not copied: ${answer.status}`);
    return { answer, created };
  };

  const count = async () =>
    (await app.query<{ count: number }>('select count(*)::int as count from event'))[0]?.count;

  return { page, send, find, copy, count };
}

/** The cookies of an answer the way a browser sends them back to this address. */
export function cookiesFor(
  { headers }: { headers: { 'set-cookie'?: string[] } },
  address: string
): string {
  return (headers['set-cookie'] ?? [])
    .filter((line) => address.startsWith(/Path=([^;]+)/.exec(line)?.[1] ?? '/'))
    .filter((line) => !line.includes('Max-Age=0'))
    .map((line) => line.split(';')[0])
    .join('; ');
}
