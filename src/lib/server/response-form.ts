import {
  MAX_NAME,
  MAX_NOTE,
  RESPONSE_STATUS,
  type ResponseProblems,
  type ResponseValues
} from '#lib/response.ts';
import type { ResponseInput } from './db/responses.ts';

interface Result {
  /** Missing when there are problems. */
  input?: ResponseInput;
  values: ResponseValues;
  problems: ResponseProblems;
}

/** Counts characters the way Postgres does. `length` counts most emoji twice. */
const characters = (text: string) => [...text].length;

/** Reads the fields of a response. Never throws, whatever the form contains. */
export function readResponse(form: FormData): Result {
  const text = (name: string) => {
    const value = form.get(name);
    // Browsers send line breaks as two characters.
    return typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : '';
  };
  const values: ResponseValues = {
    name: text('name')
      .replace(/\p{Cc}/gu, '')
      .trim(),
    status: RESPONSE_STATUS.find((status) => status === form.get('status')),
    note: text('note')
      .replace(/(?![\n\t])\p{Cc}/gu, '')
      .trim()
  };
  const { name, status, note } = values;

  const problems: ResponseProblems = {};
  if (!name || characters(name) > MAX_NAME) problems.name = true;
  if (!status) problems.status = true;
  if (characters(note) > MAX_NOTE) problems.note = true;

  if (!status || Object.keys(problems).length > 0) return { values, problems };
  return { input: { guestName: name, status, note: note || null }, values, problems };
}
