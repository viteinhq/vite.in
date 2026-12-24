import {
  MAX_COMPANIONS,
  MAX_NAME,
  MAX_NOTE,
  parseCount,
  RESPONSE_STATUS,
  type ResponseProblems,
  type ResponseValues
} from '#lib/response.ts';
import {
  characters,
  cut,
  isReadable,
  readLine,
  readLines,
  readNumberText
} from '#lib/form-text.ts';
import type { ResponseInput } from './db/responses.ts';

interface Result {
  /** Missing when there are problems. */
  input?: ResponseInput;
  values: ResponseValues;
  problems: ResponseProblems;
}

/**
 * Reads the fields of a response. Never throws, whatever the form contains. How many companions
 * the event allows is checked when the response is stored.
 */
export function readResponse(form: FormData): Result {
  // The guest counts as an adult unless the form says otherwise.
  const age = form.get('age') ?? 'adult';
  const values: ResponseValues = {
    name: readLine(form, 'name'),
    age: age === 'adult' || age === 'child' ? age : undefined,
    status: RESPONSE_STATUS.find((status) => status === form.get('status')),
    companionAdults: readNumberText(form, 'companion_adults'),
    companionChildren: readNumberText(form, 'companion_children'),
    note: readLines(form, 'note')
  };
  const { name, status, note } = values;
  // Nobody comes with a guest who does not come.
  const [adults, children] =
    status === 'no'
      ? [0, 0]
      : [parseCount(values.companionAdults), parseCount(values.companionChildren)];

  const problems: ResponseProblems = {};
  if (!isReadable(name, MAX_NAME)) problems.name = true;
  if (!values.age) problems.age = true;
  if (!status) problems.status = true;
  if (adults === null || children === null || adults + children > MAX_COMPANIONS) {
    problems.companions = true;
  }
  if (characters(note) > MAX_NOTE) problems.note = true;

  if (!status || adults === null || children === null || Object.keys(problems).length > 0) {
    // Enough to shorten a text that is a little too long.
    values.name = cut(name, 2 * MAX_NAME);
    values.note = cut(note, 2 * MAX_NOTE);
    return { values, problems };
  }
  const input = {
    guestName: name,
    isChild: values.age === 'child',
    status,
    note: note || null,
    companionAdults: adults,
    companionChildren: children
  };
  return { input, values, problems };
}
