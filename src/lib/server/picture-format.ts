/** The formats that a host can upload. Nothing else ever reaches the library for pictures. */
export type PictureFormat = 'jpeg' | 'png' | 'webp';

/** The first bytes of a file say what it is. Its name and the word of the browser do not count. */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);
/** The families of HEIC, the format of iPhones. AVIF has others. */
const HEIC = /^(hei[cmsx]|hev[cmsx])$/;
const HEIF = /^(mif1|msf1)$/;

const startsWith = (file: Buffer, bytes: Buffer) => file.subarray(0, bytes.length).equals(bytes);

/** Recognises the format of a file by its content. Undefined for everything that is not allowed. */
export function detectFormat(file: Buffer): PictureFormat | 'heic' | undefined {
  if (startsWith(file, JPEG)) return 'jpeg';
  if (startsWith(file, PNG)) return 'png';
  const text = (from: number, to: number) => file.toString('latin1', from, to);
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'webp';
  if (text(4, 8) !== 'ftyp') return undefined;
  // One that only calls itself HEIF names its families behind that. They have four letters each.
  const others = text(16, 64).match(/.{4}/gs) ?? [];
  const isHeic =
    HEIC.test(text(8, 12)) || (HEIF.test(text(8, 12)) && others.some((name) => HEIC.test(name)));
  return isHeic ? 'heic' : undefined;
}
