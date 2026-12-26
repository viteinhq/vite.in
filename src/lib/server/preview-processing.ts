import { argumentsFor, runProcess } from './own-process.ts';
import { PHOTO, type Drawing } from './preview-drawing.ts';
import code from './preview-process.ts?raw';

/** The largest file in bytes. Some chats show no picture that is larger than twice this. */
export const MAX_PREVIEW = 300_000;

/** What Node gets to run `preview-process.ts`. */
export const previewArguments = ({ photo }: Drawing, code: string): string[] => {
  const place = photo ? [String(photo.width), String(photo.height), photo.focus] : [];
  return argumentsFor(code, [PHOTO, String(MAX_PREVIEW), ...place]);
};

/** What the process reads. The photo is a file that the app has stored, so always a WebP. */
export function previewInput({ svg }: Drawing, photo?: Uint8Array): Buffer {
  const drawing = Buffer.from(svg);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(drawing.length);
  return Buffer.concat([length, drawing, ...(photo ? [photo] : [])]);
}

/** Makes the JPEG, in a process of its own. Otherwise says why not, without any data. */
export async function processPreview(
  drawing: Drawing,
  photo: Uint8Array | undefined,
  signal: AbortSignal,
  timeLimit?: number
): Promise<Buffer | { problem: string }> {
  const input = previewInput(drawing, photo);
  const ended = await runProcess(previewArguments(drawing, code), input, signal, timeLimit);
  if ('exitCode' in ended) return { problem: `exit code ${ended.exitCode}` };
  if ('problem' in ended) {
    return { problem: ended.problem === 'failed' ? ended.reason : ended.problem };
  }
  const { result } = ended;
  return result.length > 0 && result.length <= MAX_PREVIEW ? result : { problem: 'no result' };
}
