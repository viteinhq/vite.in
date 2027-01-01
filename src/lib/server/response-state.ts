import { createHash } from 'node:crypto';
import type { ResponseInput } from './db/responses.ts';

// A form for a response names the state that it was opened for. So nobody overwrites what somebody
// else has changed since without having seen it. This compares contents and not times: two changes
// can happen at the same moment.

/** A short text that stands for a value. */
export const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('base64url').slice(0, 22);

const SEPARATOR = '.';
const answerPart = (id: string, value: string) => `${id}:${digest(value)}`;
const questionOf = (part: string) => part.split(':')[0] ?? '';

/** The state of a response as a short text for a hidden field. Every answer has its own part. */
export function stateOf(response: ResponseInput): string {
  const { guestName, isChild, status, note, answers } = response;
  const { companionAdults, companionChildren, adultNames, childNames } = response;
  const own = digest([
    ...[guestName, isChild, status, note, companionAdults, companionChildren],
    ...[adultNames.toSorted(), childNames.toSorted()]
  ]);
  const parts = Object.entries(answers).map(([id, value]) => answerPart(id, value));
  return [own, ...parts.sort()].join(SEPARATOR);
}

/**
 * Whether a form was opened for the response as it is now. A question that the host has deleted
 * since does not count, because its answers are gone for everybody.
 */
export function isCurrent(state: string, stored: ResponseInput, questions: { id: string }[]) {
  const [own = '', ...parts] = state.split(SEPARATOR);
  const left = parts.filter((part) => questions.some(({ id }) => id === questionOf(part)));
  return [own, ...left].join(SEPARATOR) === stateOf(stored);
}

/** The longest state has five answers. */
const MAX_STATE = 400;

/** Reads the hidden field. Undefined in a form that does not name any state. */
export function readState(form: FormData): string | undefined {
  const value = form.get('state');
  return typeof value === 'string' && value ? value.slice(0, MAX_STATE) : undefined;
}
