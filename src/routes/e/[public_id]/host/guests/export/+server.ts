import { AsyncLocalStorage } from 'node:async_hooks';
import { error } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { getDatabase } from '#lib/server/db/client.ts';
import { readOrder, readPiece } from '#lib/server/db/guests.ts';
import { createPlaces, sendInPieces } from '#lib/server/downloads.ts';
import { fileHeading, fileRows } from '#lib/server/guest-export.ts';
import { requirePublished } from '#lib/server/host-page.ts';
import { describeError } from '#lib/server/log.ts';
import { takeTurns } from '#lib/server/turns.ts';
import type { RequestHandler } from './$types';

/** Responses in one piece of the file. With the longest texts, these are about 400 KB. */
const PIECE = 20;
/**
 * The most downloads at once. For each of them, the app keeps at most three pieces, and the system
 * at most some megabytes that are on their way.
 */
const takePlace = createPlaces({ all: 32, each: 2 });
/**
 * The largest file has about 10 MB. At 90 kbit/s, the slowest that was measured, it takes 15
 * minutes. The first limit is for the time until the system can take the next piece. It already
 * holds some megabytes then, so this can last minutes although the receiver reads all the time.
 */
const LIMITS = { stalled: 5 * 60_000, whole: 20 * 60_000 };
/** The database makes one piece after the other, for all downloads together. */
const inTurn = takeTurns();

const REASONS = {
  stalled: 'the download stood still for too long',
  whole: 'the download took too long'
};
/** The log never says which event it was. */
const logIncomplete = (reason: string) =>
  console.error(`A guest list was not sent completely: ${reason}`);

/** The event is deleted or due for it, or the link of the host is revoked. */
class NoLongerAllowed extends Error {}

/** All guests as a file. Its name says nothing about the event, because others may see it. */
export const GET: RequestHandler = async (event) => {
  const { right, hosted } = await requirePublished(event);
  const giveBack = takePlace(hosted.id);
  if (!giveBack) {
    return new Response(m.export_busy(), {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '300' }
    });
  }
  try {
    const order = await inTurn(() => readOrder(getDatabase(), right));
    // The link may have been revoked while this was waiting.
    if (!order) error(404);
    const { ids, questions, hasList } = order;
    const options = { questions, hasList, locale: event.locals.locale, timeZone: hosted.timezone };
    const encoder = new TextEncoder();
    /** The responses with these numbers. Fails once the host may no longer read them. */
    const readNext = (ids: string[]) =>
      inTurn(async () => {
        // Whoever has left while this was waiting gets nothing any more.
        const guests = event.request.signal.aborted
          ? []
          : await readPiece(getDatabase(), right, ids);
        if (!guests) throw new NoLongerAllowed();
        return guests;
      });
    let position = -1;
    const makeNext = async () => {
      if (position === -1) {
        position = 0;
        return encoder.encode(fileHeading(options));
      }
      const start = position;
      position += PIECE;
      const numbers = new Map(ids.slice(start, position).map((id, i) => [id, start + i + 1]));
      // Also asks after the last piece, so that a file only ends normally when all of it was allowed.
      const guests = await readNext([...numbers.keys()]);
      if (numbers.size === 0) return undefined;
      return encoder.encode(
        fileRows(
          guests.map((guest) => ({ ...guest, number: numbers.get(guest.id) ?? 0 })),
          options
        )
      );
    };
    // The texts need to know the language of this request, also after its answer has begun.
    const inRequest = AsyncLocalStorage.snapshot();
    const file = sendInPieces(
      () =>
        inRequest(makeNext).catch((reason: unknown) => {
          // Too late for an error page. The browser reports a download that has failed.
          logIncomplete(
            reason instanceof NoLongerAllowed ? 'no longer allowed' : describeError(reason)
          );
          throw reason;
        }),
      {
        ...LIMITS,
        onEnd: giveBack,
        giveUp: (reason) => {
          logIncomplete(REASONS[reason]);
          event.platform?.req.socket.destroy();
        }
      }
    );
    return new Response(file, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="${m.export_file()}"`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff'
      }
    });
  } catch (reason) {
    giveBack();
    throw reason;
  }
};
