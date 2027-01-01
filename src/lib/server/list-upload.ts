import type { RequestEvent } from '@sveltejs/kit';
import { hostToken } from './access.ts';
import { BODY_LIMIT } from './body-limits.ts';
import { limitBody, readForm, refuseBody } from './body.ts';
import { getDatabase } from './db/client.ts';
import { findHostedEvent } from './db/host-links.ts';
import { PATIENCE } from './own-process.ts';
import { createPlaces, type Leave } from './places.ts';

/**
 * The longest list of expected guests needs about 489,000 bytes: 500 names with every character as
 * an emoji, which a form sends as twelve bytes, 500 marks for children, and what separates people
 * and lines. A usual list has less than 20,000. Reading the largest form takes up to about 30
 * milliseconds, whatever it contains.
 */
const LIST_LIMIT = 512 * 1024;

/** Lists above the usual limit whose content is in memory. All others wait in the network. */
const places = createPlaces(4, PATIENCE);

const ROUTE = '/e/[public_id]/host/expected/add';

/** Why a form was not read, for `readListForm`. */
const refused = new WeakMap<Request, 'busy' | Error>();

/** True for the forms with a list of expected guests. */
export const isList = ({ request, route }: RequestEvent): boolean =>
  route.id === ROUTE && request.method === 'POST';

/**
 * Reads the body of a form with a list. It may be larger than others only if the host of this event
 * sends it. For everybody else, the usual limit applies, as on every page. A body that does not
 * announce a size within the usual limit needs a place. `leave` frees it. The caller does so once
 * the answer is ready. When the visitor leaves earlier, reading ends, and so does the request.
 */
export async function admitList(event: RequestEvent): Promise<{ request: Request; leave: Leave }> {
  const { params, request } = event;
  const noPlace = () => {};
  const usual = async () => ({ request: await limitBody(request, BODY_LIMIT), leave: noPlace });
  // Node never reads more than was announced. Without a size, the body can have any.
  const length = request.headers.get('content-length');
  const announced = length === null ? NaN : Number(length);
  if (announced <= BODY_LIMIT) return usual();

  const refuse = (reason: 'busy' | Error) => {
    const unread = refuseBody(request, reason === 'busy' ? 503 : reason);
    refused.set(unread, reason);
    return { request: unread, leave: noPlace };
  };
  const token = hostToken(event);
  let hosted;
  try {
    hosted = token && (await findHostedEvent(getDatabase(), params.public_id ?? '', token));
  } catch (cause) {
    return refuse(cause as Error);
  }
  if (!hosted) return usual();

  // One that is too large stays out of the memory, so it needs no place.
  const leave = announced > LIST_LIMIT ? noPlace : await places.enter(request.signal);
  if (!leave) return refuse('busy');
  try {
    return { request: await limitBody(request, LIST_LIMIT), leave };
  } catch (cause) {
    leave();
    throw cause;
  }
}

/** The form with a list. `busy` when too many others send one. Any other reason ends the request. */
export async function readListForm(request: Request): Promise<FormData | 'busy'> {
  const reason = refused.get(request);
  if (reason === 'busy') return reason;
  if (reason) throw reason;
  return readForm(request);
}
