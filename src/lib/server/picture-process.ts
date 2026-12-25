import sharp from 'sharp';

// Runs in a process of its own, see `picture-processing.ts`. It gets the format and the largest
// number of pixels as arguments, the picture on its standard input and nothing else: no settings,
// no database and no secret. It answers with the lengths of all pictures, 4 bytes each, and then
// with the pictures. Its text is part of the build, so it must not import other files of the app.

const LOADERS: Record<string, string> = {
  jpeg: 'VipsForeignLoadJpegBuffer',
  png: 'VipsForeignLoadPngBuffer',
  webp: 'VipsForeignLoadWebpBuffer'
};
const [, format = '', maxPixels = '', ...widths] = process.argv;
/** How much higher than wide a picture may be. WebP could not store all others. */
const MAX_HEIGHT = 4;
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
const input = Buffer.concat(chunks);

const fit = (width: number) => ({
  ...{ width, height: MAX_HEIGHT * width },
  ...{ fit: 'inside' as const, withoutEnlargement: true }
});

try {
  // By default, only the first picture of an animation. The size is checked once more below, so that
  // the reason is known.
  const options = { failOn: 'error', limitInputPixels: Number(maxPixels) } as const;
  const { width, height } = await sharp(input, { ...options, limitInputPixels: false }).metadata();
  if (width * height > Number(maxPixels)) process.exit(TOO_MANY_PIXELS);
  // Turned as it was taken, with the colours of the web. Pixels alone carry no metadata.
  const [largest = 0] = widths.map(Number);
  const { data, info } = await sharp(input, options)
    .autoOrient()
    .resize(fit(largest))
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const raw = { width: info.width, height: info.height, channels: info.channels };
  const results: Buffer[] = [];
  for (const width of widths.map(Number)) {
    results.push(await sharp(data, { raw }).resize(fit(width)).webp({ quality: 80 }).toBuffer());
  }
  const lengths = Buffer.alloc(4 * results.length);
  results.forEach((result, index) => lengths.writeUInt32BE(result.length, 4 * index));
  process.stdout.write(Buffer.concat([lengths, ...results]));
} catch {
  process.exitCode = UNREADABLE;
}
