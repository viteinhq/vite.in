import { redirect, type RequestEvent } from '@sveltejs/kit';
import { formatDay } from '#lib/deadline.ts';
import { toLocal } from '#lib/event-time.ts';
import type { Locale } from '#lib/paraglide/runtime.js';
import { RESPONSE_STATUS } from '#lib/response-rules.ts';
import { requireHost } from './access.ts';

// What the pages of a host about responses, and about expected guests, have in common.

type Hosted = Awaited<ReturnType<typeof requireHost>>['hosted'];

/**
 * Returns the event and the token if the visitor may manage it, and it is no longer a draft. Nobody
 * can respond to a draft, so the host gets its preview instead. For anybody else, status 404.
 */
export async function requirePublished(event: RequestEvent<{ public_id: string }>) {
  const publicId = event.params.public_id;
  const { token, hosted } = await requireHost(event, publicId);
  if (hosted.status === 'draft') redirect(303, `/e/${publicId}/host/preview`);
  return { right: { publicId, token }, hosted };
}

/** Until when guests should respond, and what no response means. */
export function deadlineOfHost(
  { rsvpDate, silenceMeans, startsAt, timezone }: Hosted,
  locale: Locale
) {
  const yearOfEvent = toLocal(startsAt, timezone).date.slice(0, 4);
  return rsvpDate
    ? { date: formatDay(rsvpDate, locale, yearOfEvent), silenceIsNo: silenceMeans === 'no' }
    : undefined;
}

/** Reads the number of a page from the address. The first one for everything that is no number. */
export function pageNumber({ url }: RequestEvent): number {
  const text = url.searchParams.get('page') ?? '';
  return /^\d{1,3}$/.test(text) ? Number(text) : 1;
}

export const DONE_COOKIE = 'host_done';
/** What a host has done with an entry, or that there is nothing left to do it with. */
const DONE = [
  ...(['added', 'changed', 'confirmed', 'removed', 'gone'] as const),
  ...(['links_ended', 'links_ended_elsewhere', 'links_ended_only'] as const),
  ...(['assigned', 'assigned_some', 'unassigned', 'not_listed'] as const),
  ...(['reminded', 'reminded_some'] as const)
] as const;
export type Done = (typeof DONE)[number];
/** The same for personal links. */
const PERSONAL_DONE = [
  ...(['revoked', 'restricted', 'reopened'] as const),
  ...(['outdated', 'used', 'empty', 'closed'] as const)
] as const;
/** Long enough for a slow page. */
const MAX_AGE = 60;

/** The lists that confirm a change. Each has a cookie of its own, so that none speaks for the other. */
type List = 'guests' | 'expected' | 'missing' | 'personal';
type DoneIn<L extends List> = L extends 'personal' ? (typeof PERSONAL_DONE)[number] : Done;

const rulesFor = ({ params, url }: RequestEvent<{ public_id: string }>, list: List) => ({
  path: `/e/${params.public_id}/host/${list}`,
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: url.protocol === 'https:'
});

/**
 * Leads back to the list. The page says once what has happened, and its address never does. `query`
 * names the part of the list that the host comes from, see `partOfList` and `reminderFilter`, or a page
 * below it.
 */
export function finish<L extends List = 'guests'>(
  event: RequestEvent<{ public_id: string }>,
  done: DoneIn<L>,
  list: L = 'guests' as L,
  query = ''
): never {
  const { path, ...rules } = rulesFor(event, list);
  event.cookies.set(DONE_COOKIE, done, { ...rules, path, maxAge: MAX_AGE });
  redirect(303, path + query);
}

/** What the form of a new copy has to say besides the usual. */
export interface Copied {
  /** In the event before, no response counted as a no. In the copy, it is open again. */
  silence: boolean;
  /** Only people with a personal link can respond, and nobody has one for the copy. */
  restricted: boolean;
  /** The picture could not be copied. */
  picture: boolean;
}

/** Only for the form of this one event. The cookie says nothing about its content. */
const copiedRules = ({ url }: RequestEvent, publicId: string) => ({
  path: `/e/${publicId}/host/edit`,
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: url.protocol === 'https:'
});

/** Lets the form of a copy say once what the host has to look at. */
export function tellCopied(event: RequestEvent, publicId: string, copied: Copied): void {
  const value = [
    ...['copied', copied.silence && 'silence'],
    ...[copied.restricted && 'restricted', copied.picture && 'picture']
  ];
  event.cookies.set(DONE_COOKIE, value.filter(Boolean).join('.'), {
    ...copiedRules(event, publicId),
    maxAge: MAX_AGE
  });
}

/** Reads that again, only once. */
export function takeCopied(event: RequestEvent, publicId: string): Copied | undefined {
  const value = event.cookies.get(DONE_COOKIE);
  if (value === undefined) return undefined;
  event.cookies.delete(DONE_COOKIE, copiedRules(event, publicId));
  const [first, ...others] = value.split('.');
  if (first !== 'copied') return undefined;
  return {
    silence: others.includes('silence'),
    restricted: others.includes('restricted'),
    picture: others.includes('picture')
  };
}

/** Reads the filter from the address. An unknown status shows everything. */
export const statusFilter = ({ url }: RequestEvent) =>
  RESPONSE_STATUS.find((status) => status === url.searchParams.get('status'));

/**
 * The filter and the page of the responses in an address, as a query of its own. Empty for the
 * beginning of the whole list. Nothing else of the address gets into it.
 */
export function partOfList(event: RequestEvent): string {
  const status = statusFilter(event);
  const page = pageNumber(event);
  const query = new URLSearchParams({
    ...(status && { status }),
    ...(page > 1 && { page: String(page) })
  }).toString();
  return query && `?${query}`;
}

/** Reads from the address which households a host wants to see: with a reminder, or without one. */
export const reminderFilter = ({ url }: RequestEvent) =>
  (['yes', 'no'] as const).find((value) => value === url.searchParams.get('reminded'));

/** What the page has to say, only once. */
export function takeDone<L extends List = 'guests'>(
  event: RequestEvent<{ public_id: string }>,
  list: L = 'guests' as L
): DoneIn<L> | undefined {
  const value = event.cookies.get(DONE_COOKIE);
  if (value === undefined) return undefined;
  event.cookies.delete(DONE_COOKIE, rulesFor(event, list));
  const known: readonly string[] = list === 'personal' ? PERSONAL_DONE : DONE;
  return known.includes(value) ? (value as DoneIn<L>) : undefined;
}
