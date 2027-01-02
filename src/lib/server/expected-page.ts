import { error, type RequestEvent } from '@sveltejs/kit';
import { MAX_NAME, type NameProblem, type Person, type PersonValues } from '#lib/expected.ts';
import { cut } from '#lib/form-text.ts';
import { isUuid } from '#lib/uuid.ts';
import { hostToken, rememberToken, requireHost } from './access.ts';
import { readConfig } from './config.ts';
import type { Outcome } from './db/expected.ts';
import type { Right } from './db/host-links.ts';
import { readPerson } from './expected-text.ts';

// What the pages about expected guests have in common. They exist for a draft, too.

type Event = RequestEvent<{ public_id: string }>;

/** Returns what a change needs if the visitor may manage the event. Otherwise, status 404. */
export async function requireRight(event: Event): Promise<Right> {
  const publicId = event.params.public_id;
  const { token } = await requireHost(event, publicId);
  return { publicId, token, retentionDays: readConfig().retentionDays };
}

/** Takes what a change has returned. A draft has more time now, and so has its cookie. */
export function resultOf<Result>(
  event: Event,
  outcome: Outcome<Result> | undefined
): Result | 'closed' {
  const token = hostToken(event);
  if (!outcome || !token) error(404);
  if (outcome.draft) rememberToken(event, 'host', token, outcome.draft);
  return outcome.result;
}

/** Reads an ID from the address. Status 404 for everything that is none. */
export function idFrom({ url }: RequestEvent, name = 'id'): string {
  const id = url.searchParams.get(name);
  if (!isUuid(id)) error(404);
  return id;
}

/** Reads a hidden field. Undefined when the form does not have it. */
export function readText(form: FormData, name: string): string | undefined {
  const value = form.get(name);
  return typeof value === 'string' ? value : undefined;
}

/** The fields of one person. Undefined when the form does not have them. */
export function readPersonFields(
  form: FormData,
  suffix: string
): { person: Person; values: PersonValues; problem?: NameProblem } | undefined {
  const text = readText(form, `name_${suffix}`);
  if (text === undefined) return undefined;
  const { problem, ...read } = readPerson(text);
  // The mark behind a name always counts.
  const isChild = read.isChild || form.get(`age_${suffix}`) === 'child';
  return {
    person: { name: read.name, isChild },
    values: { name: cut(read.name, 2 * MAX_NAME), age: isChild ? 'child' : 'adult' },
    problem
  };
}
