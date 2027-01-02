// Who may do what with an event, and when. Pages, actions and the code of the database all ask here,
// so that no page offers what the server refuses.

/**
 * Where an event stands. `closed` while the host takes no more responses. A cancellation comes
 * first, also after the start.
 */
export const PHASES = ['draft', 'open', 'closed', 'started', 'cancelled'] as const;
export type Phase = (typeof PHASES)[number];

const PUBLISHED = ['open', 'closed', 'started', 'cancelled'] as const;
const BEFORE_START = ['open', 'closed'] as const;

const RULES = {
  /** A guest responds for the first time. */
  respond: ['open'],
  /** Somebody responds with a personal link for their household. */
  respondPersonally: ['open'],
  /** A personal link shows the invitation. */
  openPersonally: PUBLISHED,
  /** A guest changes the own response. While it is `closed`, see also `response-rules.ts`. */
  change: BEFORE_START,
  /** A guest agrees to the new date. */
  confirm: BEFORE_START,
  /** Pages offer guests the event for their calendar. */
  calendar: ['open', 'closed', 'cancelled'],
  /** A guest deletes the own response. */
  withdraw: PUBLISHED,
  /** The host adds or corrects a guest. */
  enter: ['open', 'closed', 'started'],
  /** The host enters that a guest has agreed to the new date. */
  vouch: BEFORE_START,
  /** The host removes a response. */
  remove: PUBLISHED,
  /** The host says to which household on the list a response belongs, or takes that back. */
  assign: PUBLISHED,
  /** The host adds people to the list of those who are expected, or changes them. */
  expect: ['draft', 'open', 'closed', 'started'],
  /** The host takes people off this list. */
  strike: PHASES,
  /** The host creates personal links. */
  link: BEFORE_START,
  /** The host revokes personal links. */
  unlink: PHASES,
  /** The host decides whether the open link takes responses, or only shows the invitation. */
  restrict: ['draft', ...BEFORE_START],
  /** The host removes the picture. */
  removePicture: PHASES,
  /**
   * Pages offer texts to remind guests, and the host notes whom they have reminded. While it is
   * `closed`, only guests who can still confirm get one.
   */
  remind: BEFORE_START,
  /** The host changes the event, its questions or its picture. */
  edit: ['draft', ...BEFORE_START],
  /** The host closes the responses or opens them again. */
  pause: BEFORE_START,
  cancel: BEFORE_START,
  /** The host takes back the cancellation. Only until the start, which the caller checks. */
  reinstate: ['cancelled'],
  /** The host makes a new draft out of the event. */
  copy: PUBLISHED,
  /** The host prints the invitation. */
  print: ['open', 'closed', 'started']
} as const satisfies Record<string, readonly Phase[]>;

export type Action = keyof typeof RULES;

/** In which phases somebody may do this. */
export const phasesFor = (action: Action): readonly Phase[] => RULES[action];

export const may = (action: Action, phase: Phase): boolean => phasesFor(action).includes(phase);
