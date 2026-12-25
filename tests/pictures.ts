import { crc32, deflateSync } from 'node:zlib';
import sharp, { type Sharp } from 'sharp';
import { request } from './http.ts';

// Every picture is made here, so that the repository contains none and everybody sees what is in it.

const MEGABYTE = 1024 * 1024;

const plain = (width: number, height: number, background = '#3366cc') =>
  sharp({ create: { width, height, channels: 3, background } });

/** An ordinary photo, with some noise so that it is not trivial to compress. */
export const photo = (width = 900, height = 600) =>
  sharp({
    create: {
      ...{ width, height, channels: 3, background: '#808080' },
      noise: { type: 'gaussian', mean: 128, sigma: 20 }
    }
  })
    .jpeg()
    .toBuffer();

/** The colours of the corners: top left, top right, bottom left, bottom right. */
export const CORNERS = { red: [0, 0], green: [1, 0], blue: [0, 1], white: [1, 1] } as const;
const COLOURS = { red: '#ff0000', green: '#00ff00', blue: '#0000ff', white: '#ffffff' };

/** A picture of 60 by 40, whose corners all look different. */
export async function corners(): Promise<Buffer> {
  const quarter = (background: string) =>
    plain(30, 20, background).png().toBuffer({ resolveWithObject: false });
  const parts = await Promise.all(
    Object.entries(CORNERS).map(async ([name, [x, y]]) => ({
      input: await quarter(COLOURS[name as keyof typeof COLOURS]),
      left: 30 * x,
      top: 20 * y
    }))
  );
  return plain(60, 40).composite(parts).png().toBuffer();
}

/** The names of the colours in the corners of a picture, in the order of `CORNERS`. */
export async function readCorners(picture: Uint8Array) {
  const { data, info } = await sharp(picture).raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  return Object.values(CORNERS).map(([x, y]) => {
    const column = Math.floor(width * (0.25 + 0.5 * x));
    const row = Math.floor(height * (0.25 + 0.5 * y));
    const at = (row * width + column) * channels;
    const [r = 0, g = 0, b = 0] = data.subarray(at, at + 3);
    const [isRed, isGreen, isBlue] = [r > 128, g > 128, b > 128];
    if (isRed && isGreen && isBlue) return 'white';
    return isRed ? 'red' : isGreen ? 'green' : isBlue ? 'blue' : 'black';
  });
}

/** How a camera stores a picture that it says to turn in this way, from 1 to 8. */
export async function turned(
  orientation: number,
  format: 'jpeg' | 'png' = 'jpeg'
): Promise<Buffer> {
  const upright = await corners();
  // What a camera with this number has seen. The number says how to undo it.
  const undo: Record<number, (picture: Sharp) => Sharp> = {
    1: (it) => it,
    2: (it) => it.flop(),
    3: (it) => it.rotate(180),
    4: (it) => it.flip(),
    5: (it) => it.flop().rotate(270),
    6: (it) => it.rotate(270),
    7: (it) => it.flop().rotate(90),
    8: (it) => it.rotate(90)
  };
  // sharp always mirrors first, whatever the order here is.
  const stored = await (undo[orientation] ?? ((it) => it))(sharp(upright)).png().toBuffer();
  const result = sharp(stored).withMetadata({ orientation });
  if (format === 'png') return result.png().toBuffer();
  return result.jpeg({ quality: 100, chromaSubsampling: '4:4:4' }).toBuffer();
}

/** Adds a segment to a JPEG, directly behind its first two bytes. */
function addSegment(jpeg: Buffer, marker: number, content: string): Buffer<ArrayBuffer> {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(content.length + 2, 2);
  return Buffer.concat([
    jpeg.subarray(0, 2),
    head,
    Buffer.from(content, 'latin1'),
    jpeg.subarray(2)
  ]);
}

/** What `secretPhoto` contains besides its pixels. */
export const SECRETS = [
  'Secret camera',
  'Secret owner',
  'Secret xmp',
  'Secret iptc',
  'Secret comment'
];

/** A photo with a place, a camera and everything else that programs write into a file. */
export async function secretPhoto(): Promise<Buffer> {
  const photo = await plain(1200, 900)
    .withIccProfile('p3')
    .withExif({
      IFD0: { Make: 'Secret camera', Copyright: 'Secret owner' },
      IFD3: {
        ...{ GPSLatitudeRef: 'N', GPSLatitude: '47/1 22/1 0/1' },
        ...{ GPSLongitudeRef: 'E', GPSLongitude: '8/1 32/1 0/1' }
      }
    })
    .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><x:a>Secret xmp</x:a></x:xmpmeta>')
    .jpeg()
    .toBuffer();
  const iptc = 'Photoshop 3.0\0' + '8BIM\x04\x04\0\0\0\0\0\x10' + '\x1c\x02\x78\0\x0bSecret iptc';
  return addSegment(addSegment(photo, 0xed, iptc), 0xfe, 'Secret comment');
}

/** Pure red of a screen with more colours than the web. */
export const wideColours = (format: 'jpeg' | 'png' = 'jpeg') =>
  plain(300, 200, '#ff0000').withIccProfile('p3').toFormat(format).toBuffer();

export const cmyk = () => plain(300, 200, '#ff0000').toColourspace('cmyk').jpeg().toBuffer();

export const transparent = () =>
  sharp({ create: { width: 200, height: 100, channels: 4, background: '#ff000000' } })
    .png()
    .toBuffer();

/** The same with a list of colours, whose opacity stands in a part of its own. */
export const transparentPalette = async () =>
  sharp(await transparent())
    .png({ palette: true })
    .toBuffer();

/** Two pictures one after the other: first red, then blue. */
export async function animatedWebp(): Promise<Buffer> {
  const frames = await Promise.all(
    ['#ff0000', '#0000ff'].map((colour) => plain(300, 200, colour).png().toBuffer())
  );
  return sharp(frames, { join: { animated: true } })
    .webp()
    .toBuffer();
}

function chunk(type: string, content: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), content]);
  const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(content.length);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, sum]);
}
/** The compressed pixels of a PNG. */
function pixelsOf(png: Buffer): Buffer {
  const found: Buffer[] = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    const end = at + 8 + png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') found.push(png.subarray(at + 8, end));
  }
  return Buffer.concat(found);
}
/** The same as `animatedWebp`. sharp cannot write it, so it is put together here. */
export async function animatedPng(): Promise<Buffer> {
  const [red = Buffer.alloc(0), blue = Buffer.alloc(0)] = await Promise.all(
    ['#ff0000', '#0000ff'].map((colour) => plain(300, 200, colour).png().toBuffer())
  );
  const control = (number: number) => {
    const content = Buffer.alloc(26);
    content.writeUInt32BE(number, 0);
    content.writeUInt32BE(300, 4);
    content.writeUInt32BE(200, 8);
    content.writeUInt16BE(1, 20);
    content.writeUInt16BE(10, 22);
    return chunk('fcTL', content);
  };
  const count = Buffer.alloc(8);
  count.writeUInt32BE(2);
  const number = Buffer.alloc(4);
  number.writeUInt32BE(2);
  // The signature and the first chunk have 33 bytes.
  return Buffer.concat([
    ...[red.subarray(0, 33), chunk('acTL', count), control(0), chunk('IDAT', pixelsOf(red))],
    ...[control(1), chunk('fdAT', Buffer.concat([number, pixelsOf(blue)]))],
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/** Puts further parts into a PNG, behind its first one. */
const addChunks = (png: Buffer, chunks: Buffer[]) =>
  Buffer.concat([png.subarray(0, 33), ...chunks, png.subarray(33)]);

/** The types of all parts of a PNG. */
export function chunksOf(png: Buffer): string[] {
  const types: string[] = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    types.push(png.toString('latin1', at + 4, at + 8));
  }
  return types;
}

/** A small PNG with many texts that would take 1.5 GB when somebody unpacks them. */
export async function withLongTexts(): Promise<Buffer> {
  const text = deflateSync(Buffer.alloc(7_500_000, 'x'));
  const chunks = Array.from({ length: 200 }, (_, index) =>
    chunk('zTXt', Buffer.concat([Buffer.from(`Text ${index}\0\0`), text]))
  );
  return addChunks(await corners(), chunks);
}

/** A profile for printing, made longer with zeros. Programs only use the parts that it lists. */
async function printProfile(size: number): Promise<Buffer> {
  const { icc = Buffer.alloc(0) } = await sharp(
    await plain(9, 9).withIccProfile('cmyk').jpeg().toBuffer()
  ).metadata();
  const profile = Buffer.concat([icc, Buffer.alloc(size - icc.length)]);
  profile.writeUInt32BE(size);
  return profile;
}
/** A picture for printing, pure red, whose profile has as many bytes as asked for. */
export async function printed(size: number): Promise<Buffer> {
  const profile = await printProfile(size);
  const PART = 65_000;
  const count = Math.ceil(size / PART);
  let jpeg: Buffer = await cmyk();
  // The last part first, because each one goes directly behind the beginning of the file.
  for (let number = count; number > 0; number--) {
    const part = profile.toString('latin1', (number - 1) * PART, number * PART);
    const head = `ICC_PROFILE\0${String.fromCharCode(number, count)}`;
    jpeg = addSegment(jpeg, 0xe2, head + part);
  }
  return jpeg;
}
/** The same for a PNG, whose profile is compressed. Its size has to be a multiple of four. */
export async function withProfile(size: number): Promise<Buffer> {
  const profile = Buffer.alloc(size);
  const { icc = Buffer.alloc(0) } = await sharp(await wideColours()).metadata();
  icc.copy(profile);
  profile.writeUInt32BE(size);
  const content = Buffer.concat([Buffer.from('Profile\0\0'), deflateSync(profile)]);
  return addChunks(await corners(), [chunk('iCCP', content)]);
}

/** Fills a picture up to the largest file, with bytes that mean nothing. */
const filled = async (picture: Promise<Buffer>) => {
  const content = await picture;
  return Buffer.concat([content, Buffer.alloc(10 * MEGABYTE - content.length)]);
};
/** Pictures within all limits that need the most memory. */
export const demanding = {
  png: () =>
    filled(
      sharp({ create: { width: 30_000, height: 1666, channels: 4, background: '#ff000080' } })
        .withMetadata({ orientation: 6 })
        .png({ progressive: true })
        .toBuffer()
    ),
  jpeg: () =>
    filled(
      plain(30_000, 1666)
        .withMetadata({ orientation: 6 })
        .jpeg({ progressive: true, chromaSubsampling: '4:4:4' })
        .toBuffer()
    )
};

/** Fewer than 50 million pixels, but more than the app takes: too long, and with 16 bits. */
export const tooLong = () => plain(30_001, 10).png().toBuffer();
export const tooDeep = () =>
  sharp({ create: { width: 5100, height: 5000, channels: 4, background: '#ff000080' } })
    .toColourspace('rgb16')
    .png({ compressionLevel: 9 })
    .toBuffer();

/** 56 million pixels of one colour, in a few kilobytes. */
export const huge = () => plain(8000, 7000).png({ compressionLevel: 9 }).toBuffer();

export const cutOff = async () => {
  const whole = await photo();
  return whole.subarray(0, Math.floor(whole.length * 0.6));
};

/** A picture that can be read, with as many bytes as asked for. */
export const ofSize = async (size: number) => {
  const picture = await photo();
  return Buffer.concat([picture, Buffer.alloc(size - picture.length)]);
};
export const tooLarge = () => ofSize(11 * MEGABYTE);

export const SCRIPT = '<script>alert("Secret script")</script>';
export const svg = () =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9">${SCRIPT}</svg>`);
export const html = () => Buffer.from(`<!doctype html><title>x</title>${SCRIPT}`);
export const tiff = () => plain(30, 20).tiff().toBuffer();
export const gif = () => plain(30, 20).gif().toBuffer();
export const avif = () => plain(30, 20).avif().toBuffer();
/** The beginning of a photo of an iPhone. The rest does not matter, nothing reads it. */
export const heic = () => Buffer.from('\0\0\0\x18ftypheic\0\0\0\0mif1heic\0\0\0\0', 'latin1');
/** Reads as a picture and as a page. */
export const polyglot = async () =>
  Buffer.concat([addSegment(await photo(), 0xfe, `*/=1;${SCRIPT}`), html()]);

interface Upload {
  /** The file, or several of them. */
  picture?: Uint8Array | Uint8Array[];
  name?: string;
  type?: string;
  fields?: Record<string, string>;
  cookie?: string;
  origin: string;
}

/** Encodes a form with files as a browser does. */
export async function encode({
  picture = [],
  name = 'photo.jpg',
  type = 'image/jpeg',
  fields
}: Omit<Upload, 'origin'>) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ alt: '', focus: 'center', ...fields })) {
    form.append(key, value);
  }
  for (const file of [picture].flat()) {
    form.append('picture', new File([new Uint8Array(file)], name, { type }));
  }
  const encoded = new Response(form);
  return {
    body: new Uint8Array(await encoded.arrayBuffer()),
    type: encoded.headers.get('content-type') ?? ''
  };
}

/** Sends the form of the page for the picture. */
export async function upload(port: number, address: string, { cookie, origin, ...form }: Upload) {
  const { body, type } = await encode(form);
  return request(port, {
    method: 'POST',
    path: `${address}/host/image?/upload`,
    headers: {
      ...{ origin, accept: 'text/html', 'accept-language': 'en', 'content-type': type },
      ...{ 'content-length': String(body.length), ...(cookie && { cookie }) }
    },
    body
  });
}
