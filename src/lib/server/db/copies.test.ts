import { getColumns, is } from 'drizzle-orm';
import { PgTable, snakeCase, text } from 'drizzle-orm/pg-core';
import { expect, test } from 'vitest';
import { COPYING } from './copies.ts';
import * as schema from './schema.ts';

// Whoever adds a column or a table decides here what happens to it when a host copies an event. See
// the table «Einordnung aller Felder» in docs/specs/2.6-event-kopieren.md.

/** Names every column that is only in the tables, or only in the rules. */
function differences(tables: Record<string, unknown>, rules: Record<string, object>): string[] {
  const names = (all: [string, object][]) =>
    all.flatMap(([table, columns]) => Object.keys(columns).map((column) => `${table}.${column}`));
  const stored = names(
    Object.entries(tables).flatMap(([name, table]) =>
      is(table, PgTable) ? [[name, getColumns(table)] as [string, object]] : []
    )
  );
  const ruled = names(Object.entries(rules));
  return [
    ...stored.filter((name) => !ruled.includes(name)),
    ...ruled.filter((name) => !stored.includes(name))
  ];
}

test('every column of every table says whether a copy takes it over', () => {
  expect(differences(schema, COPYING)).toEqual([]);
});

test('a column or a table without a rule is found, and a rule without a column', () => {
  const added = snakeCase.table('added', { first: text(), second: text() });
  expect(differences({ added }, {})).toEqual(['added.first', 'added.second']);
  expect(differences({ added }, { added: { first: 'copied' } })).toEqual(['added.second']);
  expect(differences({}, { added: { first: 'copied' } })).toEqual(['added.first']);
});

test('nothing that belongs to guests or to a link is taken over', () => {
  const copied = (rules: object) => Object.values(rules).includes('copied');
  const { response, companion, answer, hostLink, guestLink, fileDeletion } = COPYING;
  for (const rules of [response, companion, answer, hostLink, guestLink, fileDeletion]) {
    expect(copied(rules)).toBe(false);
  }
});
