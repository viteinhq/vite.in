import { error } from '@sveltejs/kit';
import { BODY_LIMIT, MAX_FIELDS } from './body-limits.ts';
import { readForm } from './body.ts';

/**
 * A boundary as RFC 2046 allows it, with at least 16 characters as browsers send it. This keeps the
 * search for it fast. Some of its characters need quotes in the header.
 */
const BOUNDARY =
  /^multipart\/form-data *; *boundary=(?:([\w'+.-]{16,70})|"([\w'()+,./:=? -]{15,69}[\w'()+,./:=?-])")$/i;

/**
 * True when everything around the values of a form is small. Looks at the bytes, before anything
 * parses them: names and headers of any size would take the parser far longer than a file.
 */
function hasSmallHeaders(body: Buffer, boundary: string): boolean {
  const delimiter = `--${boundary}`;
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

/**
 * Reads the form with a picture. Only the picture itself may be larger than any other form, else the
 * status is 413. The type has to name one boundary, as browsers do, and nothing else.
 */
export async function readPictureForm(
  body: Buffer<ArrayBuffer>,
  contentType: string
): Promise<FormData> {
  const [, plain, quoted] = BOUNDARY.exec(contentType) ?? [];
  const boundary = plain ?? quoted;
  if (boundary === undefined) error(400);
  if (!hasSmallHeaders(body, boundary)) error(413);
  const { length } = body;
  // Written anew, so that the parser uses the same boundary as the check above.
  const headers = { 'content-type': `multipart/form-data; boundary="${boundary}"` };
  const form = await readForm(new Response(body, { headers }));
  const pictures = form.getAll('picture').filter((value) => value instanceof File);
  const size = pictures.reduce((sum, picture) => sum + picture.size, 0);
  if (length - size > BODY_LIMIT) error(413);
  return form;
}
