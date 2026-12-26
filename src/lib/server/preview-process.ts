import { writeFileSync } from 'node:fs';

// Runs in a process of its own, see `preview-processing.ts`. It gets the drawing and the photo on its
// standard input, with the length of the drawing in front, and the place of the photo as arguments.
// It answers with a JPEG. Its text is part of the build, so it must not import other files of the app.

try {
  // When Linux has no memory left, it ends this process and not the app.
  writeFileSync('/proc/self/oom_score_adj', '1000');
} catch {
  // Other systems have no such setting.
}
const { default: sharp } = await import('sharp');

const [, place, maxBytes, width, height, position] = process.argv;

// The app has made the drawing and the photo itself. Nothing else can be read.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: ['VipsForeignLoadSvgBuffer', 'VipsForeignLoadWebpBuffer'] });
sharp.cache(false);
sharp.concurrency(1);

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
const input = Buffer.concat(chunks);
const end = 4 + input.readUInt32BE(0);
let svg = input.toString('utf8', 4, end);
const photo = input.subarray(end);
if (photo.length > 0) {
  const fitted = await sharp(photo)
    .resize(Number(width), Number(height), { fit: 'cover', position })
    .png({ compressionLevel: 1 })
    .toBuffer();
  svg = svg.replace(`href="${place}"`, `href="data:image/png;base64,${fitted.toString('base64')}"`);
}
const { data, info } = await sharp(Buffer.from(svg), { unlimited: true })
  .flatten({ background: 'white' })
  .toColourspace('srgb')
  .raw()
  .toBuffer({ resolveWithObject: true });
const raw = { width: info.width, height: info.height, channels: info.channels };

let result: Buffer | undefined;
// The first quality is almost always small enough.
for (const quality of [84, 72, 58, 44, 30, 15]) {
  result = await sharp(data, { raw })
    .jpeg({ quality, chromaSubsampling: quality > 60 ? '4:4:4' : '4:2:0', mozjpeg: true })
    .toBuffer();
  if (result.length <= Number(maxBytes)) break;
}
if (result) process.stdout.write(result);
