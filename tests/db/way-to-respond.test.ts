import { randomUUID } from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import type { Action, Phase } from '#lib/event-rules.ts';
import { createEventWithHostLink } from '#lib/server/db/host-links.ts';
import { migrateDatabase } from '#lib/server/db/migrate.ts';
import { respondPersonally } from '#lib/server/db/personal-responses.ts';
import { guestLink, household, invitee } from '#lib/server/db/schema.ts';
import { dateState } from '#lib/server/event-state.ts';
import { stateOfPeople } from '#lib/server/expected-state.ts';
import { hashToken, newToken } from '#lib/server/token.ts';
import { newResponseInput, respondTo } from '../response.ts';
import { POSTGRES_VERSIONS, usePostgres } from './postgres.ts';

// Today both ways to respond are possible in the same phases. So this takes one of them away.

const taken = vi.hoisted(() => ({ action: '' }));
vi.mock('#lib/event-rules.ts', async (original) => {
  const rules = await original<typeof import('#lib/event-rules.ts')>();
  const may = (action: Action, phase: Phase) => action !== taken.action && rules.may(action, phase);
  return { ...rules, may };
});

describe.each(POSTGRES_VERSIONS)('a new response on Postgres %i', (version) => {
  const postgres = usePostgres(version);
  let pool: Pool;
  let db: NodePgDatabase;
  beforeAll(async () => {
    const url = await postgres.createDatabase();
    await migrateDatabase(url);
    pool = new Pool({ connectionString: url });
    db = drizzle({ client: pool });
  });
  afterAll(() => pool.end());

  test.each([
    ['respond', 'paused', 'stored'],
    ['respondPersonally', 'stored', 'paused'],
    ['', 'stored', 'stored']
  ])('follows the rule for its own way, without: %s', async (action, open, personal) => {
    const event = await createEventWithHostLink(
      db,
      {
        ...{ title: 'Party', theme: 'plakat', locale: 'en-GB', hostName: 'Kim' },
        ...{ startsAt: new Date(Date.now() + 1e9), timezone: 'Europe/Zurich', status: 'published' }
      },
      newToken(),
      30
    );
    if (!event) throw new Error('The event was not created');
    const [home, token] = [{ id: randomUUID(), eventId: event.id, position: 1 }, newToken()];
    await db.insert(household).values(home);
    const person = { id: randomUUID(), name: 'Anna', isChild: false };
    await db.insert(invitee).values({ ...person, householdId: home.id, position: 1 });
    await db
      .insert(guestLink)
      .values({ eventId: event.id, householdId: home.id, tokenHash: hashToken(token) });

    taken.action = action;
    const kindOf = (result: unknown) => (typeof result === 'object' ? 'stored' : result);
    expect(kindOf(await respondTo(db, event.publicId, newToken(), newResponseInput({})))).toBe(
      open
    );
    const input = { ...newResponseInput({}), chosen: [], peopleState: stateOfPeople([person]) };
    expect(
      kindOf(
        await respondPersonally(
          ...([db, event.publicId, { personal: token, answer: newToken() }, input] as const),
          dateState(event)
        )
      )
    ).toBe(personal);
  });
});
