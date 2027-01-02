import type { Person } from '#lib/expected.ts';
import { greetingNames } from '#lib/household-form.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Locale } from '#lib/paraglide/runtime.js';
import { BYTE_ORDER_MARK, csvRows } from './csv.ts';

/**
 * A table with one row for each household: its names, and its personal link. `invitation` is the
 * language of the event, because guests read the names.
 */
export function linkTable(
  households: { people: Pick<Person, 'name'>[]; token: string }[],
  { origin, locale, invitation }: { origin: string; locale: Locale; invitation: Locale }
): string {
  const rows = households.map(({ people, token }) => [
    greetingNames(people, invitation),
    `${origin}/p/${token}`
  ]);
  const heading = [m.links_column_names(), m.links_column_link()];
  return BYTE_ORDER_MARK + csvRows([heading, ...rows], locale === 'de-CH' ? ';' : ',');
}
