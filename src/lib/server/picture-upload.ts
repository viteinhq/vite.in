import { error, isHttpError, type RequestEvent } from '@sveltejs/kit';
import { characters, cut, isVisible, readLine } from '#lib/form-text.ts';
import {
  DEFAULT_FOCUS,
  isFocus,
  MAX_ALT,
  type PictureDetails,
  type PictureProblem,
  type PictureProblems,
  type PictureValues
} from '#lib/picture.ts';
import { hostToken } from './access.ts';
import { BODY_LIMIT, MAX_FIELDS } from './body-limits.ts';
import { limitBody, readForm, refuseBody } from './body.ts';
import { readConfig } from './config.ts';
import { getDatabase } from './db/client.ts';
import type { Event } from './db/events.ts';
import { findHostedEvent } from './db/host-links.ts';
import { announceFiles, dropFiles, storePicture } from './db/pictures.ts';
import type { Right } from './db/questions.ts';
import { deleteFilesSoon } from './jobs.ts';
import {
  fileNamesOf,
  folderProblem,
  newStorageKey,
  reportStorage,
  writeFiles
} from './picture-files.ts';
import { detectFormat } from './picture-format.ts';
import { processPicture } from './picture-processing.ts';
import { createPlaces, type Leave } from './places.ts';

/** The largest picture in bytes, unless `BODY_SIZE_LIMIT` allows less. */
const MAX_PICTURE = 10 * 1024 * 1024;

/** How long an upload waits for its turn, in milliseconds. */
const PATIENCE = 15_000;
/**
 * Uploads whose content is in memory, with 30 to 40 MB for each of the largest. All others wait in
 * the network, before they are read. More than are processed, because a slow phone needs minutes.
 */
const bodies = createPlaces(8, PATIENCE);
/** Pictures that are processed. This needs far more memory than the upload itself. */
const processing = createPlaces(2, PATIENCE);

/** The only form that may be larger, see `body-limits.ts` for all others. */
const ROUTE = '/e/[public_id]/host/image';
const ACTION = '/upload';

/** The largest picture that this instance accepts, in bytes. */
export const maxPictureSize = (): number =>
  Math.min(MAX_PICTURE, Math.max(readConfig().bodySizeLimit - BODY_LIMIT, 0));

/** True for the form with a picture. Finds the name of the action in the same way as SvelteKit. */
export const isUpload = ({ request, route, url }: RequestEvent): boolean =>
  route.id === ROUTE &&
  request.method === 'POST' &&
  [...url.searchParams.keys()].find((name) => name.startsWith('/')) === ACTION &&
  // Browsers send files only like this. Any other form has the usual limit.
  /^multipart\/form-data\b/i.test(request.headers.get('content-type') ?? '');

/**
 * Reads the body of an upload, if a host sends it and there is room for it. Otherwise, nothing is
 * read, and reading the body fails with the status that explains why: 404 without the right to the
 * event, 409 when it can no longer be changed, 413 when the body is too large, 503 when too many
 * others upload something. If the database fails, reading the body fails in the same way, so that
 * the visitor sees the usual page for errors. `leave` frees the place. The caller does so once the
 * answer is ready.
 */
export async function admitUpload(
  event: RequestEvent
): Promise<{ request: Request; leave: Leave }> {
  const { params, request } = event;
  const refuse = (reason: number | Error) => ({
    request: refuseBody(request, reason),
    leave: () => {}
  });
  const token = hostToken(event);
  let hosted;
  try {
    hosted = token && (await findHostedEvent(getDatabase(), params.public_id ?? '', token));
  } catch (cause) {
    return refuse(cause as Error);
  }
  if (!hosted) return refuse(404);
  if (!hosted.editable) return refuse(409);
  const limit = MAX_PICTURE + BODY_LIMIT;
  // Needs no memory, so it needs no place either.
  if (Number(request.headers.get('content-length')) > limit) {
    return { request: await limitBody(request, limit), leave: () => {} };
  }
  const leave = await bodies.enter(request.signal);
  if (!leave) return refuse(503);
  try {
    return { request: await limitBody(request, limit), leave };
  } catch (error) {
    leave();
    throw error;
  }
}

const PROBLEMS: Record<number, PictureProblem> = { 408: 'slow', 413: 'large', 503: 'busy' };

/**
 * True when everything around the values of a form is small. Looks at the bytes, before anything
 * parses them: names and headers of any size would take the parser far longer than a file.
 */
function hasSmallHeaders(body: Buffer, contentType: string): boolean {
  const [, quoted, plain] = /boundary=(?:"([^"]+)"|([^\s;]+))/i.exec(contentType) ?? [];
  const delimiter = `--${quoted ?? plain}`;
  let values = 0;
  let at = body.indexOf(delimiter);
  for (let parts = 0; at !== -1 && parts <= MAX_FIELDS; parts++) {
    const next = body.indexOf(delimiter, at + delimiter.length);
    const part = body.subarray(at, next === -1 ? body.length : next);
    const headers = part.indexOf('\r\n\r\n');
    if (headers !== -1) values += part.length - headers;
    at = next;
  }
  return body.length - values <= BODY_LIMIT;
}

/** The form of an upload, or why it was not read. Every other reason ends the request. */
export async function readUpload(request: Request): Promise<FormData | PictureProblem | 'closed'> {
  let body: Buffer<ArrayBuffer>;
  try {
    body = Buffer.from(await request.arrayBuffer());
  } catch (cause) {
    const status = isHttpError(cause) ? cause.status : 0;
    const reason = status === 409 ? 'closed' : PROBLEMS[status];
    if (reason) return reason;
    throw cause;
  }
  const headers = { 'content-type': request.headers.get('content-type') ?? '' };
  if (!hasSmallHeaders(body, headers['content-type'])) error(413);
  const form = await readForm(new Request(request.url, { method: 'POST', headers, body }));
  // Only the picture itself may be larger than any other form.
  const pictures = form.getAll('picture').filter((value) => value instanceof File);
  const size = pictures.reduce((sum, picture) => sum + picture.size, 0);
  if (body.length - size > BODY_LIMIT) error(413);
  return form;
}

/** The file of the form. Browsers send an empty one without a name when nothing is chosen. */
export function readFile(form: FormData): File | 'several' | undefined {
  const files = form
    .getAll('picture')
    .filter((value) => value instanceof File)
    .filter(({ name, size }) => name !== '' || size > 0);
  return files.length > 1 ? 'several' : files[0];
}

/** Reads everything about the picture except the file. */
export function readDetails(form: FormData): {
  details?: PictureDetails;
  values: PictureValues;
  problems: PictureProblems;
} {
  const alt = readLine(form, 'alt');
  const focus = form.get('focus');
  const values = { alt: cut(alt, 2 * MAX_ALT), focus: isFocus(focus) ? focus : DEFAULT_FOCUS };
  const problems: PictureProblems = {};
  if (characters(alt) > MAX_ALT) problems.alt = true;
  if (!isFocus(focus)) problems.focus = true;
  if (problems.alt || !isFocus(focus)) return { values, problems };
  return { details: { alt: isVisible(alt) ? alt : null, focus }, values, problems };
}

/** The codes of Postgres for a query that had to wait too long, see `client.ts`. */
const WAITED = ['55P03', '57014'];

/** Runs a change. `busy` when others were changing the same event for too long. */
export async function orBusy<Result>(change: Promise<Result>): Promise<Result | 'busy'> {
  try {
    return await change;
  } catch (cause) {
    // Drizzle wraps the error of the driver.
    const { code } = Object((cause as Error).cause ?? cause) as { code?: string };
    if (code && WAITED.includes(code)) return 'busy';
    throw cause;
  }
}

/** Checks the file and makes the pictures for the invitation out of it. */
async function convert(file: File, signal: AbortSignal): Promise<Buffer[] | PictureProblem> {
  if (file.size > maxPictureSize()) return 'large';
  const input = Buffer.from(await file.arrayBuffer());
  if (input.length === 0) return 'unreadable';
  const format = detectFormat(input);
  if (!format) return 'format';
  if (format === 'heic') return 'heic';
  // Before all the work. The folder is checked once more when the files are written.
  const problem = await folderProblem(readConfig().dataDir);
  if (problem) {
    reportStorage(problem);
    return 'storage';
  }
  const leave = await processing.enter(signal);
  if (!leave) return 'busy';
  try {
    const result = await processPicture(input, format, signal);
    // Not the fault of the picture. Nobody waits for the answer of a visitor who has gone.
    return result === 'failed' || result === 'gone' ? 'storage' : result;
  } finally {
    leave();
  }
}

/**
 * Stores a picture in place of the one before. The files are written first, and only the last step
 * leads to them. If anything goes wrong, they are on the list of files to delete.
 */
export async function savePicture(
  file: File,
  right: Right,
  details: PictureDetails,
  signal: AbortSignal
): Promise<Event | PictureProblem | 'closed' | undefined> {
  const pictures = await convert(file, signal);
  if (typeof pictures === 'string') return pictures;

  const db = getDatabase();
  const storageKey = newStorageKey();
  const fileNames = fileNamesOf(storageKey);
  let isStored = false;
  try {
    await announceFiles(db, fileNames);
    const problem = await writeFiles(
      readConfig().dataDir,
      pictures.map((content, index) => ({ fileName: fileNames[index] ?? '', content }))
    );
    reportStorage(problem);
    if (problem) return 'storage';
    const stored = await orBusy(storePicture(db, right, { storageKey, fileNames, ...details }));
    isStored = typeof stored === 'object';
    return stored === 'late' ? 'slow' : stored;
  } finally {
    // If this fails, too, the entries become due by themselves.
    if (!isStored) await dropFiles(db, fileNames).catch(() => {});
    deleteFilesSoon();
  }
}
