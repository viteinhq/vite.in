import { assignmentsOf } from './assignments.ts';
import type { Party, useParty } from './party.ts';
import { visibleText } from './text.ts';

// The page about missing guests as a host reads it, and its form, sent without the page.

const SECTIONS = {
  open: 'Open',
  probable: 'Probably responded',
  maybe: 'Maybe',
  unconfirmed: 'Not confirmed'
};
const NUMBERS = /<strong[^>]*data-length="\d"[^>]*>(\d+)<\/strong>[^]*?<b(?: [^>]*)?>(\d+)<\/b>/;

export function missingOf(app: ReturnType<typeof useParty>) {
  const assignments = assignmentsOf(app);
  const { expected } = assignments;
  const base = (party: Party) => `${party.address}/host/missing`;

  const open = (party: Party, query = '', language = 'en') =>
    app.get(base(party) + query, party.cookie, language);

  /** The text of every row, group by group, and the two numbers. */
  const look = async (party: Party, query = '') => {
    const { status, body } = await open(party, query);
    if (status !== 200) throw new Error(`The page did not open: ${status}`);
    const rowsOf = (name: string) => {
      const section = body
        .split('<section')
        .find((part) => visibleText(`<section${part}`).trim().startsWith(`${name} (`));
      const rows = (section?.split('</section>')[0] ?? '').split('<li').slice(1);
      return rows.map((row) => visibleText(`<li${row.split('</li>')[0] ?? ''}`).trim());
    };
    const [, sure, most] = NUMBERS.exec(body) ?? [];
    return {
      ...{ sure: Number(sure), most: Number(most) },
      ...{ open: rowsOf(SECTIONS.open), probable: rowsOf(SECTIONS.probable) },
      ...{ maybe: rowsOf(SECTIONS.maybe), unconfirmed: rowsOf(SECTIONS.unconfirmed) }
    };
  };

  /** The texts that the page offers for WhatsApp, each one once. */
  const texts = async (party: Party, query = '') => {
    const { body } = await open(party, query);
    const links = [...body.matchAll(/href="https:\/\/wa\.me\/\?text=([^"]*)"/g)];
    return [...new Set(links.map(([, text = '']) => decodeURIComponent(text)))];
  };

  /** Sends the form for these households. */
  const markAll = (party: Party, ids: string[], { cookie = party.cookie, query = '' } = {}) =>
    app.postBody(
      base(party) + query,
      ids.map((id) => `household=${encodeURIComponent(id)}`).join('&'),
      cookie
    );
  const idOf = async (party: Party, name: string) =>
    (await expected.person(party, name)).household.id;
  /** The same for the households with these names. */
  const mark = async (party: Party, ...names: string[]) =>
    markAll(party, await Promise.all(names.map((name) => idOf(party, name))));

  /** When each household was last reminded, by the name of its first person. */
  const reminders = async ({ id }: { id: string }) => {
    const rows = await app.query<{ name: string; at: Date | null }>(
      `select name, reminded_at as at from household
       join invitee on household_id = household.id and invitee.position = 1
       where event_id = $1 order by household.position`,
      [id]
    );
    return Object.fromEntries(rows.map(({ name, at }) => [name, at]));
  };

  return { ...{ base, open, look, texts, markAll, mark, idOf, reminders }, assignments, expected };
}
