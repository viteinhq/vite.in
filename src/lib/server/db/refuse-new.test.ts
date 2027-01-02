import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { expect, test, vi } from 'vitest';
import type { Action, Phase } from '#lib/event-rules.ts';
import { refuseNew } from './responses.ts';

// Today both ways to respond are possible in the same phases. So this takes one of them away.

const taken = vi.hoisted(() => ({ action: '' }));
vi.mock('#lib/event-rules.ts', async (original) => {
  const rules = await original<typeof import('#lib/event-rules.ts')>();
  const may = (action: Action, phase: Phase) => action !== taken.action && rules.may(action, phase);
  return { ...rules, may };
});

type Input = Parameters<typeof refuseNew>;

test.each(['respond', 'respondPersonally'] as const)(
  'a new response follows the rule for its own way: %s',
  async (way) => {
    // The answer of the database that the event is full, which comes after the rule.
    const rows = { select: () => ({ from: () => ({ where: () => [{ full: true }] }) }) };
    const ask = () =>
      refuseNew(rows as unknown as NodePgDatabase, { id: 'event', phase: 'open' } as Input[1], {
        way,
        settled: {} as Input[2]['settled'],
        stored: undefined,
        dateOf: ''
      });
    taken.action = way;
    expect(await ask()).toBe('paused');
    taken.action = way === 'respond' ? 'respondPersonally' : 'respond';
    expect(await ask()).toBe('full');
  }
);
