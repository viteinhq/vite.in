import { AsyncLocalStorage } from 'node:async_hooks';
import { m } from '#lib/paraglide/messages.js';
import { getDatabase } from '#lib/server/db/client.ts';
import { listGuests, readOrder } from '#lib/server/db/guests.ts';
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
const takePlace = createPlaces({ all: 16, each: 2 });
/** The largest file has about 10 MB. It arrives in time from 70 kbit/s on. */
const LIMITS = { stalled: 2 * 60_000, whole: 20 * 60_000 };
/** The database makes one piece after the other, for all downloads together. */
const inTurn = takeTurns();

/** All guests as a file. Its name says nothing about the event, because others may see it. */
export const GET: RequestHandler = async (event) => {
  const { hosted } = await requirePublished(event);
  const giveBack = takePlace(hosted.id);
  if (!giveBack) {
    return new Response(m.export_busy(), {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '120' }
    });
  }
  try {
    const { ids, questions } = await inTurn(() => readOrder(getDatabase(), hosted.id));
    const options = { questions, locale: event.locals.locale, timeZone: hosted.timezone };
    const encoder = new TextEncoder();
    let position = -1;
    const makeNext = async () => {
      if (position === -1) {
        position = 0;
        return encoder.encode(fileHeading(options));
      }
      if (position >= ids.length) return undefined;
      const start = position;
      position += PIECE;
      const numbers = new Map(ids.slice(start, position).map((id, i) => [id, start + i + 1]));
      const guests = await inTurn(async () =>
        // Whoever has left while this was waiting gets nothing any more.
        event.request.signal.aborted
          ? []
          : await listGuests(getDatabase(), hosted.id, [...numbers.keys()])
      );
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
        inRequest(makeNext).catch((error: unknown) => {
          // Too late for an error page. The browser reports a download that has failed.
          console.error(`A guest list was not sent completely: ${describeError(error)}`);
          throw error;
        }),
      { ...LIMITS, onEnd: giveBack, disconnect: () => event.platform?.req.socket.destroy() }
    );
    return new Response(file, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="${m.export_file()}"`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff'
      }
    });
  } catch (error) {
    giveBack();
    throw error;
  }
};
