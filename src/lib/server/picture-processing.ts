import { PICTURE_WIDTHS } from '#lib/picture.ts';
import { argumentsFor, runProcess } from './own-process.ts';
import type { PictureFormat } from './picture-format.ts';
import code from './picture-process.ts?raw';

/** More would need too much memory. A photo of a phone has 12 to 50 million. */
const MAX_PIXELS = 50_000_000;
/** The longest side. Panoramas of phones have up to about 17,000 pixels. */
const MAX_SIDE = 30_000;
/**
 * All pixels as the library holds them, in bytes: 50 million with four colours of 8 bits. With 16
 * bits, a photo of that size would not fit into the largest file anyway.
 */
const MAX_BYTES = 200_000_000;
const LIMITS = [MAX_PIXELS, MAX_SIDE, MAX_BYTES];

/** What Node gets to run `picture-process.ts`. */
export const processArguments = (format: PictureFormat, code: string): string[] =>
  argumentsFor(code, [format, ...[...LIMITS, ...PICTURE_WIDTHS].map(String)]);

/** The exit codes of `picture-process.ts`. */
const REASONS: Record<number, 'unreadable' | 'pixels'> = { 10: 'unreadable', 11: 'pixels' };

export type Processed = Buffer[] | 'unreadable' | 'pixels' | 'slow' | 'failed' | 'gone';

/** Takes the pictures out of the answer, see `picture-process.ts`. */
function split(answer: Buffer): Buffer[] | undefined {
  const start = 4 * PICTURE_WIDTHS.length;
  if (answer.length < start) return undefined;
  let at = start;
  const pictures = PICTURE_WIDTHS.map((_, index) => {
    const length = answer.readUInt32BE(4 * index);
    at += length;
    return answer.subarray(at - length, at);
  });
  return at === answer.length && pictures.every(({ length }) => length > 0) ? pictures : undefined;
}

/**
 * Turns an uploaded picture into the files of `PICTURE_WIDTHS`, without anything else that it
 * contained. A process of its own does the work, see `own-process.ts`.
 *
 * `gone` when the visitor has left. Nothing is left running when this returns.
 */
export async function processPicture(
  input: Uint8Array,
  format: PictureFormat,
  signal: AbortSignal,
  timeLimit?: number
): Promise<Processed> {
  const ended = await runProcess(processArguments(format, code), input, signal, timeLimit);
  const fail = (reason: string) => {
    console.error(`A picture could not be processed (${reason})`);
    return 'failed' as const;
  };
  if ('problem' in ended) {
    return ended.problem === 'failed' ? fail(ended.reason) : ended.problem;
  }
  const exitCode = 'exitCode' in ended ? ended.exitCode : 0;
  const result = 'result' in ended ? split(ended.result) : REASONS[exitCode];
  return result ?? fail(`exit code ${exitCode}`);
}
