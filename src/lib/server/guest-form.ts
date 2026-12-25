import type { ResponseInput } from './db/responses.ts';
import { readResponse } from './response-form.ts';

const FIELDS = [
  ...['status', 'age', 'companion_adults', 'companion_children', 'adult_names', 'child_names']
];

/**
 * Reads what a host enters about a guest, in the same way as the form of a guest. A note and answers
 * only come from guests, so they are never read here. `known` is what the host cannot change.
 */
export function readGuest(form: FormData, known?: Pick<ResponseInput, 'guestName' | 'isChild'>) {
  const own = new FormData();
  for (const name of known ? FIELDS : ['name', ...FIELDS]) {
    const value = form.get(name);
    if (typeof value === 'string') own.set(name, value);
  }
  if (known) {
    own.set('name', known.guestName);
    own.set('age', known.isChild ? 'child' : 'adult');
  }
  return readResponse(own);
}
