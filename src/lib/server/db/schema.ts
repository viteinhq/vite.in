import { randomBytes } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  snakeCase,
  text,
  timestamp,
  uuid,
  varchar,
  type AnyPgColumn
} from 'drizzle-orm/pg-core';

// Every table with data about guests or events must be deleted together with its event.
// After a change here, run `pnpm db:generate`. Never edit a committed migration.

const id = () => uuid().primaryKey().defaultRandom();
const instant = () => timestamp({ withTimezone: true });
const createdAt = () => instant().notNull().defaultNow();
const updatedAt = () => createdAt().$onUpdate(() => new Date());
const name = () => varchar({ length: 80 });

const oneOf = (column: AnyPgColumn, values: readonly string[]): SQL =>
  sql`${column} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;

const EVENT_STATUS = ['draft', 'published', 'cancelled'] as const;
const RESPONSE_STATUS = ['yes', 'no', 'maybe'] as const;
const SILENCE_MEANS = ['open', 'no'] as const;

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
    rsvpDeadline: instant(),
    /** What a missing response counts as after the deadline. */
    silenceMeans: text({ enum: SILENCE_MEANS }).notNull().default('open'),
    maxCompanions: integer().notNull().default(0),
    status: text({ enum: EVENT_STATUS }).notNull().default('draft'),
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
    editTokenHash: text().notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (table) => [
    index().on(table.eventId),
    check('response_status_check', oneOf(table.status, RESPONSE_STATUS))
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
    isChild: boolean().notNull().default(false)
  },
  (table) => [index().on(table.responseId)]
);
