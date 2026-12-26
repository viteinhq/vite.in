import { writeFileSync } from 'node:fs';

// Runs in a process of its own, see `picture-processing.ts`. It gets the format and the limits as
// arguments, the picture on its standard input and nothing else. It answers with the lengths of all
// pictures, 4 bytes each, and then with the pictures. Its text is part of the build, so it must not
// import other files of the app.

try {
  // When Linux has no memory left, it ends this process and not the app.
  writeFileSync('/proc/self/oom_score_adj', '1000');
} catch {
  // Other systems have no such setting.
}
// Only now, because its libraries need memory, too.
const { default: sharp } = await import('sharp');

const LOADERS: Record<string, string> = {
  jpeg: 'VipsForeignLoadJpegBuffer',
  png: 'VipsForeignLoadPngBuffer',
  webp: 'VipsForeignLoadWebpBuffer'
};
const [, format = '', ...numbers] = process.argv;
const [maxPixels = 0, maxSide = 0, maxBytes = 0, ...widths] = numbers.map(Number);
/** How much higher than wide a picture may be. WebP could not store all others. */
const MAX_HEIGHT = 4;
/** The largest profile of colours in bytes. Those for printing have up to 3 million. */
const MAX_PROFILE = 4_000_000;
/** The exit codes for a picture that cannot be used. All others mean that something is broken. */
const UNREADABLE = 10;
const TOO_MANY_PIXELS = 11;

// The picture can only be read as what its first bytes say.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: [LOADERS[format] ?? ''].filter(Boolean) });
// Nothing is used twice, and two pictures at once already use two processors.
sharp.cache(false);
sharp.concurrency(1);

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk as Buffer);

/** What the library uses of a PNG besides its pixels: opacity, colours and how to turn it. */
const USEFUL = ['tRNS', 'iCCP', 'eXIf'];

/**
 * Leaves out all parts of a PNG that do not matter for its pixels, such as texts. The library would
 * unpack them all. A part that is not complete stays as it is. Works within the same memory.
 */
function withoutExtras(png: Buffer): Buffer {
  const seen = new Set<string>();
  // Behind the signature: where the next part begins, and where it goes.
  let from = 8;
  let to = 8;
  let type = '';
  while (type !== 'IEND' && from + 12 <= png.length) {
    const end = Math.min(from + 12 + png.readUInt32BE(from), png.length);
    type = png.toString('latin1', from + 4, from + 8);
    // A small first letter means that a program may ignore the part.
    const isExtra = /^[a-z]/.test(type) && (!USEFUL.includes(type) || seen.has(type));
    if (!isExtra) {
      png.copyWithin(to, from, end);
      to += end - from;
      if (USEFUL.includes(type)) seen.add(type);
    }
    from = end;
  }
  return png.subarray(0, to);
}

const fit = (width: number) => ({
  ...{ width, height: MAX_HEIGHT * width },
  ...{ fit: 'inside' as const, withoutEnlargement: true }
});

try {
  const file = Buffer.concat(chunks);
  const input = format === 'png' ? withoutExtras(file) : file;
  // By default, only the first picture of an animation. The size is checked once more below, so that
  // the reason is known.
  const options = { failOn: 'error', limitInputPixels: maxPixels } as const;
  const { width, height, channels, depth, icc } = await sharp(input, {
    ...options,
    limitInputPixels: false
  }).metadata();
  const pixels = width * height;
  // Together, these limits decide how much memory a picture needs, see `docs/betrieb.md`.
  const bytes = pixels * channels * (depth === 'uchar' ? 1 : 2);
  if (pixels > maxPixels || Math.max(width, height) > maxSide || bytes > maxBytes) {
    process.exit(TOO_MANY_PIXELS);
  }
  // The library holds it several times, and it does not count above.
  if (icc && icc.length > MAX_PROFILE) process.exit(UNREADABLE);
  // Turned as it was taken, with the colours of the web. Pixels alone carry no metadata.
  const [largest = 0] = widths;
  const { data, info } = await sharp(input, options)
    .autoOrient()
    .resize(fit(largest))
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const raw = { width: info.width, height: info.height, channels: info.channels };
  const results: Buffer[] = [];
  for (const width of widths) {
    results.push(await sharp(data, { raw }).resize(fit(width)).webp({ quality: 80 }).toBuffer());
  }
  const lengths = Buffer.alloc(4 * results.length);
  results.forEach((result, index) => lengths.writeUInt32BE(result.length, 4 * index));
  process.stdout.write(Buffer.concat([lengths, ...results]));
} catch {
  process.exitCode = UNREADABLE;
}
