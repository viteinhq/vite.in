import { expect, test } from 'vitest';
import { may, PHASES, type Action } from './event-rules.ts';

// The table «Wer wann was darf» of docs/specs/1.7. `tests/db/permissions.test.ts` asks the server.
test.each<[Action, open: boolean, closed: boolean, started: boolean, cancelled: boolean]>([
  ['respond', true, false, false, false],
  ['change', true, true, false, false],
  ['confirm', true, true, false, false],
  ['withdraw', true, true, true, true],
  ['enter', true, true, true, false],
  ['vouch', true, true, false, false],
  ['remove', true, true, true, true],
  ['removePicture', true, true, true, true],
  // Package 2.1.
  ['expect', true, true, true, false],
  ['strike', true, true, true, true],
  // Package 2.2.
  ['assign', true, true, true, true],
  // Package 2.3.
  ['remind', true, true, false, false],
  // Package 2.4.
  ['link', true, true, false, false],
  ['unlink', true, true, true, true],
  ['restrict', true, true, false, false],
  ['openPersonally', true, true, true, true],
  ['respondPersonally', true, false, false, false],
  // Package 2.6.
  ['copy', true, true, true, true],
  // Package 1.8. The file itself stays until the event is deleted.
  ['calendar', true, true, false, true]
])('%s', (action, ...expected) => {
  const phases = PHASES.filter((phase) => phase !== 'draft');
  expect(phases.map((phase) => may(action, phase))).toEqual(expected);
});

// The other actions of a draft are about what guests do, or stand in package 1.7.
test.each<[Action, draft: boolean]>([
  ['expect', true],
  ['strike', true],
  ['enter', false],
  ['remove', false],
  ['assign', false],
  ['remind', false],
  ['link', false],
  ['unlink', true],
  ['restrict', true],
  ['openPersonally', false],
  ['respondPersonally', false],
  ['copy', false]
])('%s in a draft', (action, expected) => {
  expect(may(action, 'draft')).toBe(expected);
});
