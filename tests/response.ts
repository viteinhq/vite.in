import type { ResponseInput } from '#lib/server/db/responses.ts';

/** What an adult responds who comes alone. */
export const newResponseInput = (values: Partial<ResponseInput> = {}): ResponseInput => ({
  guestName: 'Ada',
  isChild: false,
  status: 'yes',
  note: null,
  companionAdults: 0,
  companionChildren: 0,
  adultNames: [],
  childNames: [],
  answers: {},
  ...values
});
