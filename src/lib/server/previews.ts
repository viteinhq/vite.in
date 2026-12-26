import { setTimeout as sleep } from 'node:timers/promises';
import { eventDateParts, formatEventDate, formatEventDay } from '#lib/event-time.ts';
import { matchLocale } from '#lib/locale.ts';
import { baseLocale } from '#lib/paraglide/runtime.js';
import { designOf } from '#lib/ui/themes.ts';
import { readConfig } from './config.ts';
import { getDatabase } from './db/client.ts';
import type { Changed } from './db/events.ts';
import { describeDatabaseError } from './db/migrate.ts';
import { announceFiles, dropFiles } from './db/pictures.ts';
import { findPreviewSource, storePreview, type PreviewSource } from './db/previews.ts';
import { deleteFilesSoon } from './jobs.ts';
import { orBusy } from './picture-upload.ts';
import { processing } from './own-process.ts';
import {
  fileNameOf,
  folderProblem,
  newStorageKey,
  previewNameOf,
  readStoredFile,
  reportStorage,
  writeFiles
} from './picture-files.ts';
import { drawPreview } from './preview-drawing.ts';
import { processPreview } from './preview-processing.ts';
import { drawableText } from './preview-text.ts';

// Makes the pictures that chats show for an invitation: when it is published, after a change that is
// visible in them, and when the host saves an event that has none. Never when somebody asks for one.

/** How long an answer waits. The host copies the link at once, and chats keep what they see first. */
const PATIENCE = 5_000;
/** How often the app starts again, when the event changes or everything is busy in the meantime. */
const ATTEMPTS = 5;
const PAUSE = 500;

/** `again`: the event has changed, and the picture that is being made may already be outdated. */
const running = new Map<string, { again: boolean; done: Promise<void> }>();
let stopping: AbortController | undefined;

/** Ends the work when the app stops. What it has written so far is on the list of files to delete. */
function stopSignal(): AbortSignal {
  if (!stopping) {
    const created = (stopping = new AbortController());
    process.once('sveltekit:shutdown', () => created.abort());
  }
  return stopping.signal;
}

/** True when the font of the template has all letters of the title. Otherwise, no attempt helps. */
export const canShow = ({ title, theme }: Pick<PreviewSource, 'title' | 'theme'>): boolean =>
  drawableText(designOf(theme, 1).theme, title) !== undefined;

/** Draws the picture in the language of the event. Undefined when its font lacks letters. */
export function drawingOf(source: PreviewSource, focus: PreviewSource['focus']) {
  const { title, startsAt, timezone } = source;
  const locale = matchLocale(source.locale) ?? baseLocale;
  return drawPreview(
    designOf(source.theme, source.themeVariant),
    {
      title,
      date: formatEventDate(startsAt, timezone, locale),
      parts: eventDateParts(startsAt, timezone, locale),
      day: formatEventDay(startsAt, timezone, locale)
    },
    focus ?? undefined
  );
}

/**
 * Makes one attempt. `again` when another one can succeed, also when the app stops, and otherwise
 * nothing is left to do.
 */
async function attempt(eventId: string, signal: AbortSignal): Promise<'again' | void> {
  const db = getDatabase();
  const { dataDir } = readConfig();
  const source = await findPreviewSource(db, eventId);
  if (!source) return;
  // Before anything else is needed for it. The picture without text applies.
  if (!canShow(source)) return;
  const problem = await folderProblem(dataDir);
  if (problem) return reportStorage(problem);

  const leave = await processing.enter(signal);
  if (!leave) return 'again';
  let result;
  try {
    // Missing when it was replaced a moment ago, or after an incomplete backup.
    const photo =
      source.storageKey === null
        ? undefined
        : await readStoredFile(dataDir, fileNameOf(source.storageKey, 1600));
    const drawing = drawingOf(source, photo ? source.focus : null);
    if (!drawing) return;
    result = await processPreview(drawing, photo, signal);
  } finally {
    leave();
  }
  if (signal.aborted) return 'again';
  if (!Buffer.isBuffer(result)) return report(result.problem);

  const storageKey = newStorageKey();
  const fileName = previewNameOf(storageKey);
  let isStored = false;
  try {
    await announceFiles(db, [fileName]);
    const problem = await writeFiles(dataDir, [{ fileName, content: result }]);
    reportStorage(problem);
    if (problem) return;
    const stored = await orBusy(storePreview(db, eventId, source, { storageKey, fileName }));
    isStored = stored === 'stored';
    return isStored ? undefined : 'again';
  } finally {
    // If this fails, too, the entry becomes due by itself.
    if (!isStored) await dropFiles(db, [fileName]).catch(() => {});
  }
}

let hasReportedStop = false;

/** Names neither the event nor its title. */
const report = (reason: string) =>
  console.error(`A picture for chats could not be made (${reason})`);

async function make(eventId: string, state: { again: boolean }, signal: AbortSignal) {
  let left = ATTEMPTS;
  try {
    while (!signal.aborted) {
      state.again = false;
      let result;
      try {
        result = await attempt(eventId, signal);
      } catch (error) {
        // The database is closed at the same time.
        if (signal.aborted) result = 'again' as const;
        else report(describeDatabaseError(error));
      }
      if (state.again) left = ATTEMPTS;
      else if (result !== 'again') return;
      else if (--left === 0) return report('too busy');
      else await sleep(PAUSE, undefined, { signal }).catch(() => {});
    }
    // Once for all events. The next saving of each makes up for it.
    if (!hasReportedStop) report('the app stopped');
    hasReportedStop = true;
  } finally {
    // In the same step as the decision to end, so that no change is overlooked.
    running.delete(eventId);
    deleteFilesSoon();
  }
}

/**
 * Makes a picture for chats if a change of an event asks for it. Returns when it is stored, or
 * after some seconds, while the work goes on. Never fails: until there is a picture, the one of the
 * template without text applies.
 */
export async function renewPreview({ id, previewDue }: Changed): Promise<void> {
  if (!previewDue) return;
  const signal = stopSignal();
  let state = running.get(id);
  if (state) state.again = true;
  else {
    state = { again: false, done: Promise.resolve() };
    running.set(id, state);
    state.done = make(id, state, signal);
  }
  const waiting = new AbortController();
  await Promise.race([
    state.done,
    sleep(PATIENCE, undefined, { signal: waiting.signal }).catch(() => {})
  ]);
  waiting.abort();
}
