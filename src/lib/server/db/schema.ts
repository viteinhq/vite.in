import { randomBytes } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  primaryKey,
  snakeCase,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
  type AnyPgColumn
} from 'drizzle-orm/pg-core';

// Every table with data about guests or events must be deleted together with its event.
// After a change here, run `pnpm db:generate`. Never edit a committed migration.

const id = () => uuid().primaryKey().defaultRandom();
const instant = () => timestamp({ withTimezone: true });
/** For moments that are compared with each other. JavaScript knows nothing smaller either. */
const moment = () => timestamp({ withTimezone: true, precision: 3 });
const createdAt = () => instant().notNull().defaultNow();
const updatedAt = () => createdAt().$onUpdate(() => new Date());
const name = () => varchar({ length: 80 });

const oneOf = (column: AnyPgColumn, values: readonly string[]): SQL =>
  sql`${column} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;

const EVENT_STATUS = ['draft', 'published', 'cancelled'] as const;
const RESPONSE_STATUS = ['yes', 'no', 'maybe'] as const;
const SILENCE_MEANS = ['open', 'no'] as const;
const QUESTION_TYPE = ['text', 'choice', 'yes_no', 'diet'] as const;
/** What the host has uploaded, and what chats show for the invitation. */
const ASSET_KIND = ['picture', 'preview'] as const;
const FOCUS = ['top', 'center', 'bottom'] as const;

/** What an important change has replaced. The dates are texts such as `2027-06-12T16:00:00.000Z`. */
export interface PreviousDetails {
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  locationName: string | null;
  address: string | null;
}

/** 128 random bits, so that nobody can guess the address of an invitation. */
const newPublicId = () => randomBytes(16).toString('base64url');

export const event = snakeCase.table(
  'event',
  {
    id: id(),
    publicId: text().notNull().unique().$defaultFn(newPublicId),
    title: varchar({ length: 120 }).notNull(),
    description: varchar({ length: 4000 }),
    /** Pages show an unknown template, or unknown colours, as the first design. See `designOf`. */
    theme: varchar({ length: 50 }).notNull().default('plakat'),
    themeVariant: integer().notNull().default(1),
    /** A few characters that stand out, such as `40`. The form counts them as readers do. */
    highlight: varchar({ length: 100 }),
    locale: varchar({ length: 35 }).notNull(),
    startsAt: instant().notNull(),
    endsAt: instant(),
    /** IANA name such as `Europe/Zurich`. */
    timezone: varchar({ length: 64 }).notNull(),
    locationName: name(),
    address: varchar({ length: 500 }),
    /** The last day to respond at the place of the event, such as `2027-06-05`. */
    rsvpDate: date({ mode: 'string' }),
    /** The end of that day. Calculated by `createEvent` and `updateEvent`, never by hand. */
    rsvpDeadline: instant(),
    /** What a missing response counts as after the deadline. */
    silenceMeans: text({ enum: SILENCE_MEANS }).notNull().default('open'),
    maxCompanions: integer().notNull().default(0),
    allowMaybe: boolean().notNull().default(true),
    /** Since when the host takes no more responses. */
    responsesClosedAt: instant(),
    /** Everybody with the link of the invitation can respond. Otherwise, only with a personal one. */
    openReplies: boolean().notNull().default(true),
    status: text({ enum: EVENT_STATUS }).notNull().default('draft'),
    /** What date and place were before their last change, once the event was published. */
    previousDetails: jsonb().$type<PreviousDetails>(),
    /** When that was. */
    detailsChangedAt: moment(),
    /** When the start has last moved. Earlier responses need a confirmation since. */
    rescheduledAt: moment(),
    /** When the host has taken back a cancellation. Has the same effect. */
    reinstatedAt: moment(),
    /** What the host tells the guests about the cancellation. */
    cancelMessage: varchar({ length: 500 }),
    /**
     * Which version of the event a file for calendars contains. Counted by `updateEvent`, never by
     * hand.
     */
    calendarSequence: integer().notNull().default(0),
    hostName: name().notNull(),
    /** Set by `createEvent` and `updateEvent`, never by hand. */
    deleteAfter: instant().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (table) => [
    check('event_status_check', oneOf(table.status, EVENT_STATUS)),
    check('event_silence_means_check', oneOf(table.silenceMeans, SILENCE_MEANS)),
    check('event_ends_after_start_check', sql`${table.endsAt} >= ${table.startsAt}`),
    // A difference of two instants does not depend on the time zone of the session.
    check(
      'event_max_duration_check',
      sql`${table.endsAt} - ${table.startsAt} <= interval '30 days'`
    ),
    check('event_max_companions_check', sql`${table.maxCompanions} between 0 and 10`)
  ]
);

export const hostLink = snakeCase.table(
  'host_link',
  {
    id: id(),
    eventId: uuid()
      .notNull()
      .references(() => event.id, { onDelete: 'cascade' }),
    tokenHash: text().notNull().unique(),
    label: name(),
    revokedAt: instant(),
    createdAt: createdAt()
  },
  (table) => [index().on(table.eventId)]
);

export const response = snakeCase.table(
  'response',
  {
    id: id(),
    eventId: uuid()
      .notNull()
      .references(() => event.id, { onDelete: 'cascade' }),
    guestName: name().notNull(),
    isChild: boolean().notNull().default(false),
    status: text({ enum: RESPONSE_STATUS }).notNull(),
    note: varchar({ length: 500 }),
    /** Missing for guests that the host has added. Nobody has a link for them. */
    editTokenHash: text().unique(),
    /** When the guest has last changed `status`. A change by anybody else does not count. */
    guestStatusAt: createdAt(),
    /** When the guest, or the host on their behalf, has last agreed to the date. */
    confirmedAt: moment().notNull().defaultNow(),
    addedByHost: boolean().notNull().default(false),
    /** When the host has corrected the response. Empty again once the guest has changed it. */
    changedByHostAt: instant(),
    /** The form that the host has added the guest with. So sending it twice adds nobody twice. */
    entryKey: uuid(),
    /**
     * To whom on the list of the host it belongs, once the host has said so, or because it came over
     * a personal link. Only who has such a link sees it.
     */
    householdId: uuid(),
    /**
     * The same household, as long as its personal links lead to this response. Each has only one.
     * Empty again once its links are revoked, or the household is merged or removed.
     */
    viaHouseholdId: uuid().unique(),
    /** Who on the list the guest is, when somebody has chosen the name there. */
    inviteeId: uuid().references(() => invitee.id, { onDelete: 'set null' }),
    /** The host has said that it belongs to nobody on the list. */
    notOnList: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (table) => [
    index().on(table.eventId),
    // Only so that an answer can refer to both.
    unique().on(table.eventId, table.id),
    unique().on(table.eventId, table.entryKey),
    // Both with the event, so that a response never belongs to a household of another one. Without
    // the household, the response stays, and so does its event: the migration says
    // `on delete set null (household_id)`, which Drizzle cannot express. See docs/specs/2.2.
    foreignKey({
      columns: [table.eventId, table.householdId],
      foreignColumns: [household.eventId, household.id]
    }).onDelete('set null'),
    // By hand for the same reason: `on delete set null (via_household_id)`.
    foreignKey({
      columns: [table.eventId, table.viaHouseholdId],
      foreignColumns: [household.eventId, household.id]
    }).onDelete('set null'),
    index().on(table.inviteeId),
    check(
      'response_household_check',
      sql`not (${table.notOnList} and ${table.householdId} is not null)`
    ),
    // Without a household is right, because the database empties the two one after the other.
    check(
      'response_via_household_check',
      sql`${table.viaHouseholdId} is null or (not ${table.notOnList} and coalesce(${table.householdId}, ${table.viaHouseholdId}) = ${table.viaHouseholdId})`
    ),
    check('response_status_check', oneOf(table.status, RESPONSE_STATUS)),
    check(
      'response_origin_check',
      sql`${table.addedByHost} or (${table.editTokenHash} is not null and ${table.entryKey} is null)`
    )
  ]
);

export const companion = snakeCase.table(
  'companion',
  {
    id: id(),
    responseId: uuid()
      .notNull()
      .references(() => response.id, { onDelete: 'cascade' }),
    // Optional: only the name of the person who responds is required.
    name: name(),
    isChild: boolean().notNull().default(false),
    /** The same as in `response`. */
    inviteeId: uuid().references(() => invitee.id, { onDelete: 'set null' })
  },
  (table) => [index().on(table.responseId), index().on(table.inviteeId)]
);

/** What the host asks every guest, in the order of `position`. */
export const question = snakeCase.table(
  'question',
  {
    id: id(),
    eventId: uuid()
      .notNull()
      .references(() => event.id, { onDelete: 'cascade' }),
    label: varchar({ length: 200 }).notNull(),
    type: text({ enum: QUESTION_TYPE }).notNull(),
    /** Only for `choice`. An answer repeats the text, so their order never changes its meaning. */
    options: varchar({ length: 80 }).array(),
    required: boolean().notNull().default(false),
    position: integer().notNull()
  },
  (table) => [
    // Also so that an answer can refer to both.
    unique().on(table.eventId, table.id),
    check('question_type_check', oneOf(table.type, QUESTION_TYPE)),
    check('question_position_check', sql`${table.position} between 1 and 5`),
    check(
      'question_options_check',
      sql`case when ${table.type} = 'choice'
        then coalesce(cardinality(${table.options}) between 2 and 8, false)
        else ${table.options} is null end`
    ),
    // Nobody has to say anything about their health.
    check('question_diet_optional_check', sql`${table.type} <> 'diet' or not ${table.required}`)
  ]
);

/** What a guest has answered. Without an answer, there is no row. */
export const answer = snakeCase.table(
  'answer',
  {
    eventId: uuid().notNull(),
    responseId: uuid().notNull(),
    questionId: uuid().notNull(),
    /** The text, the chosen option, or `yes` and `no`. */
    value: varchar({ length: 500 }).notNull()
  },
  (table) => [
    primaryKey({ columns: [table.responseId, table.questionId] }),
    index().on(table.questionId),
    // Both with the event, so that an answer never belongs to a question of another one.
    foreignKey({
      columns: [table.eventId, table.responseId],
      foreignColumns: [response.eventId, response.id]
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.eventId, table.questionId],
      foreignColumns: [question.eventId, question.id]
    }).onDelete('cascade')
  ]
);

/** People whom the host expects, and who respond together. Only who has their link sees them. */
export const household = snakeCase.table(
  'household',
  {
    id: id(),
    eventId: uuid()
      .notNull()
      .references(() => event.id, { onDelete: 'cascade' }),
    /** The order of the list. There may be gaps. */
    position: integer().notNull(),
    createdAt: createdAt(),
    /**
     * When the household or one of its people has last changed. Set by `expected.ts`, because a new
     * position is no change.
     */
    updatedAt: createdAt(),
    /**
     * The form that the household was entered with, and what the form said, see `expected.ts`. So
     * sending it twice adds nothing twice. Missing when the household was split from another one.
     */
    entryKey: uuid(),
    /** In which line of the form it stood, counted from 1. */
    entryLine: integer(),
    /**
     * When the host has last noted that they have reminded this household. It says nothing about the
     * people, so it does not count as a change. Guests never see it.
     */
    remindedAt: moment()
  },
  (table) => [
    index().on(table.eventId),
    // Only so that a response can refer to both.
    unique().on(table.eventId, table.id),
    unique().on(table.eventId, table.entryKey, table.entryLine),
    check('household_position_check', sql`${table.position} >= 1`),
    check(
      'household_entry_check',
      sql`(${table.entryKey} is null) = (${table.entryLine} is null) and ${table.entryLine} >= 1`
    )
  ]
);

/**
 * Secret links that the host passes on. Each leads to one household, or to one response once the app
 * sends e-mails. Whether anybody has opened it is stored nowhere.
 */
export const guestLink = snakeCase.table(
  'guest_link',
  {
    id: id(),
    eventId: uuid()
      .notNull()
      .references(() => event.id, { onDelete: 'cascade' }),
    householdId: uuid(),
    /** Nothing creates these before package 2.8. */
    responseId: uuid(),
    tokenHash: text().notNull().unique(),
    revokedAt: instant(),
    createdAt: createdAt()
  },
  (table) => [
    index().on(table.eventId),
    index().on(table.householdId),
    index().on(table.responseId),
    // Both with the event, so that a link never leads to something of another one.
    foreignKey({
      columns: [table.eventId, table.householdId],
      foreignColumns: [household.eventId, household.id]
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.eventId, table.responseId],
      foreignColumns: [response.eventId, response.id]
    }).onDelete('cascade'),
    check(
      'guest_link_target_check',
      sql`(${table.householdId} is null) <> (${table.responseId} is null)`
    )
  ]
);

/** Somebody whom the host expects. Nothing but a name and whether it is a child. */
export const invitee = snakeCase.table(
  'invitee',
  {
    id: id(),
    householdId: uuid()
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    name: name().notNull(),
    isChild: boolean().notNull().default(false),
    /** The order in the household, without gaps. */
    position: integer().notNull()
  },
  (table) => [
    unique().on(table.householdId, table.position),
    check('invitee_position_check', sql`${table.position} between 1 and 10`)
  ]
);

/** A file that belongs to an event. A trigger adds its files to `file_deletion` when it is deleted. */
export const asset = snakeCase.table(
  'asset',
  {
    /** Part of its address. A new picture has a new one. */
    id: id(),
    eventId: uuid()
      .notNull()
      .references(() => event.id, { onDelete: 'cascade' }),
    kind: text({ enum: ASSET_KIND }).notNull(),
    /** Random. The names of its files begin with it, see `picture-files.ts`. */
    storageKey: text().notNull().unique(),
    /** What the picture shows. Without it, the picture is decoration. */
    alt: varchar({ length: 200 }),
    /** The part that stays visible when the picture is higher than its place. */
    focus: text({ enum: FOCUS }).notNull().default('center'),
    createdAt: createdAt()
  },
  (table) => [
    unique().on(table.eventId, table.kind),
    check('asset_kind_check', oneOf(table.kind, ASSET_KIND)),
    check('asset_focus_check', oneOf(table.focus, FOCUS)),
    check('asset_storage_key_check', sql`${table.storageKey} ~ '^[0-9a-f]{32}$'`)
  ]
);

/** Files that must go. Names nothing but the file, so that it can stay after the event. */
export const fileDeletion = snakeCase.table('file_deletion', {
  fileName: text().primaryKey(),
  /** A file that is still being written has an hour until it counts as left behind. */
  notBefore: instant().notNull().defaultNow()
});
