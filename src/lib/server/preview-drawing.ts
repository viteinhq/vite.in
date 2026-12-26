import { render } from 'svelte/server';
import type { DatePart } from '#lib/event-time.ts';
import type { Focus } from '#lib/picture.ts';
import GardenHills from '#lib/ui/GardenHills.svelte';
import hillsSource from '#lib/ui/GardenHills.svelte?raw';
import GardenSky from '#lib/ui/GardenSky.svelte';
import skySource from '#lib/ui/GardenSky.svelte?raw';
import type { Design, Theme } from '#lib/ui/themes.ts';
import { colorsOf } from './preview-colors.ts';
import {
  CAPITALS,
  drawableText,
  drawText,
  layOut,
  type Place,
  type Style,
  type TextBlock
} from './preview-text.ts';

// Draws the picture that chats show for an invitation, as SVG. It contains shapes, the colours of
// `tokens.css` and a place for the photo, but nothing that anybody has entered.

export const PREVIEW_WIDTH = 1200;
export const PREVIEW_HEIGHT = 630;

/** What the picture shows, as finished text. */
export interface PreviewText {
  title: string;
  /** Such as `Samstag, 12. Juni 2027`. */
  date: string;
  /** The same in pieces, if the language allows it. */
  parts?: DatePart[];
  /** The number in it. */
  day: string;
}

/** The place of the host's own picture. */
export interface PhotoPlace {
  width: number;
  height: number;
  focus: Focus;
}
export interface Drawing {
  svg: string;
  photo?: PhotoPlace;
}

/** Stands in the drawing where `preview-process.ts` puts the photo. */
export const PHOTO = '#photo';

type Colors = ReturnType<typeof colorsOf>;
type Draw = (colors: Colors, text: PreviewText | undefined, photo: Focus | undefined) => Drawing;

const STYLES: Record<Theme, Style> = {
  plakat: { theme: 'plakat', tracking: -0.018 },
  papiergarten: { theme: 'papiergarten', tracking: -0.018 },
  briefkarte: { theme: 'briefkarte', tracking: -0.005 }
};

const rect = (x: number, y: number, width: number, height: number, attributes: string) =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" ${attributes}/>`;
const circle = (x: number, y: number, r: number, attributes: string) =>
  `<circle cx="${x}" cy="${y}" r="${r}" ${attributes}/>`;
/** A photo in its place, with round corners if asked for. */
const photoIn = (x: number, y: number, width: number, height: number, radius = 0) =>
  (radius
    ? `<clipPath id="corners">${rect(x, y, width, height, `rx="${radius}"`)}</clipPath>`
    : '') +
  `<image href="${PHOTO}" x="${x}" y="${y}" width="${width}" height="${height}"` +
  `${radius ? ' clip-path="url(#corners)"' : ''}/>`;
const page = (color: string) => rect(0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT, `fill="${color}"`);
/** Joins the parts of a drawing. Those that are missing leave nothing behind. */
const join = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join('');

/** Large letters, a thick line and the day, as large as there is room for it. */
const drawPoster: Draw = (colors, text, focus) => {
  const style = STYLES.plakat;
  const [ink, accent] = [colors('invite-text'), colors('invite-accent')];
  const EDGE = 60;
  const LINE = 496;
  const photo = focus && { width: 520, height: PREVIEW_HEIGHT, focus };
  const right = PREVIEW_WIDTH - (photo ? photo.width + 48 : EDGE);
  const DOT = 34;
  const BASE = LINE - 44;
  const beside = (figure?: TextBlock): Place => ({
    width: right - EDGE - (figure ? figure.width + 2 * DOT + 54 : 0),
    ...{ height: LINE - EDGE - 40, largest: 168, comfortable: 62, leading: 0.94 }
  });
  const { title, figure } = ((): { title?: TextBlock; figure?: TextBlock } => {
    if (!text) return {};
    if (photo) return { title: layOut(style, text.title, beside()) };
    const figure = layOut(style, text.day, { width: 460, height: 400, largest: 430 });
    const title = layOut(style, text.title, beside(figure));
    // A short title is larger in a line of its own, above the day.
    const line: Place = { width: right - EDGE, height: 200, largest: 190, lines: 1 };
    const above = layOut(style, text.title, line);
    if (above.lines.length > 1 || above.size < 1.2 * title.size) return { title, figure };
    const height = BASE - EDGE - above.height - 24;
    return { title: above, figure: layOut(style, text.day, { width: 460, height, largest: 430 }) };
  })();
  const datePlace: Place = { width: right - EDGE, height: 60, largest: 56, lines: 1 };
  return {
    svg: join(
      page(colors('invite-bg')),
      photo && photoIn(PREVIEW_WIDTH - photo.width, 0, photo.width, photo.height),
      photo && rect(PREVIEW_WIDTH - photo.width - 8, 0, 8, PREVIEW_HEIGHT, `fill="${ink}"`),
      rect(EDGE, LINE, right - EDGE, 10, `fill="${ink}"`),
      title && drawText(style, title, { x: EDGE, y: EDGE, color: ink }),
      text &&
        drawText(style, layOut(style, text.date, datePlace), {
          ...{ x: EDGE, y: LINE + 46, color: ink }
        }),
      figure &&
        drawText(style, figure, {
          ...{ x: right - 2 * DOT - 10, y: BASE - CAPITALS * figure.size },
          ...{ color: ink, align: 'end' }
        }),
      figure && circle(right - DOT, BASE - DOT, DOT, `fill="${accent}"`),
      !text && circle(right - 130, BASE - 130, 130, `fill="${accent}"`)
    ),
    photo
  };
};

/** The rules of a component, with the colours of the design. Movement does not matter here. */
const styleOf = (source: string, colors: Colors) =>
  (/<style>([\s\S]*?)<\/style>/.exec(source)?.[1] ?? '')
    .replace(/@media[\s\S]*$/, '')
    .replace(/var\(--([\w-]+)\)/g, (_, name: string) => colors(name));

/** Puts the drawing of a component into a place. */
const artIn = (body: string, y: number, height: number) =>
  body.replace(
    '<svg',
    `<svg xmlns="http://www.w3.org/2000/svg" x="0" y="${y}" width="${PREVIEW_WIDTH}" height="${height}"`
  );

/** Lanterns above, hills below, and the day on the moon. */
const drawGarden: Draw = (colors, text, focus) => {
  const style = STYLES.papiergarten;
  const EDGE = 60;
  const GROUND = 544;
  const HILLS = 184;
  const TOP = 156;
  const photo = focus && { width: 420, height: 315, focus };
  const [x, y] = [704, 160];
  const MAT = 14;
  const MOON = 118;
  const [moonX, moonY] = [PREVIEW_WIDTH - EDGE - MOON - 16, TOP + 104];
  const day =
    text && !photo
      ? layOut(style, text.day, { width: 1.35 * MOON, height: 200, largest: 150 })
      : undefined;
  const titlePlace: Place = {
    width: (photo ? x - MAT - 40 : moonX - MOON - 48) - EDGE,
    ...{ height: 206, largest: 124, comfortable: 50, leading: 0.98 }
  };
  const datePlace: Place = { width: PREVIEW_WIDTH - 2 * EDGE, height: 60, largest: 48, lines: 1 };
  return {
    svg: join(
      `<style>${styleOf(skySource, colors)}${styleOf(hillsSource, colors)}</style>`,
      page(colors('invite-scene')),
      !photo && circle(moonX, moonY, MOON, `fill="${colors('invite-disc')}"`),
      day &&
        drawText(style, day, {
          ...{ x: moonX, y: moonY - (CAPITALS * day.size) / 2 },
          ...{ color: colors('invite-on-disc'), align: 'center' }
        }),
      artIn(render(GardenHills).body, GROUND - HILLS, HILLS),
      rect(0, GROUND - 1, PREVIEW_WIDTH, PREVIEW_HEIGHT, `fill="${colors('invite-bg')}"`),
      photo &&
        `<g transform="rotate(2.5 ${x + photo.width / 2} ${y + photo.height / 2})">` +
          rect(
            ...([x - MAT, y - MAT, photo.width + 2 * MAT, photo.height + 2 * MAT] as const),
            `rx="28" fill="${colors('invite-form-bg')}"`
          ) +
          `${photoIn(x, y, photo.width, photo.height, 18)}</g>`,
      artIn(render(GardenSky).body, 0, HILLS),
      text &&
        drawText(style, layOut(style, text.title, titlePlace), {
          ...{ x: EDGE, y: TOP, color: colors('invite-on-scene') }
        }),
      text &&
        drawText(style, layOut(style, text.date, datePlace), {
          ...{ x: EDGE, y: GROUND + 25, color: colors('invite-when') }
        })
    ),
    photo
  };
};

/** A card with a fine frame, and the date around the day as on the page. */
const drawCard: Draw = (colors, text, focus) => {
  const style = STYLES.briefkarte;
  const [ink, accent] = [colors('invite-text'), colors('invite-accent')];
  const [MARGIN, FRAME] = [36, 14];
  const inner = {
    ...{ x: MARGIN + FRAME, y: MARGIN + FRAME },
    ...{
      width: PREVIEW_WIDTH - 2 * (MARGIN + FRAME),
      height: PREVIEW_HEIGHT - 2 * (MARGIN + FRAME)
    }
  };
  const photo = focus && { width: 440, height: inner.height - 48, focus };
  const left = photo ? inner.x + 24 + photo.width : inner.x;
  const [middle, width] = [(left + inner.x + inner.width) / 2, inner.x + inner.width - left];
  const RING = 74;
  const DATE = 448;
  const find = (name: DatePart['part']) =>
    text?.parts?.find(({ part }) => part === name)?.text.trim();
  const [weekday, month] = [find('weekday'), find('month')];
  const side = Math.min(width / 2 - RING - 60, 300);
  const cell = (content: string, center: number) => {
    const block = layOut(style, content, { width: side, height: 44, largest: 42, lines: 1 });
    const line = (y: number) => rect(center - side / 2, y, side, 2, `fill="${ink}"`);
    return (
      line(DATE - 34) +
      line(DATE + 32) +
      drawText(style, block, {
        ...{ x: center, y: DATE - (CAPITALS * block.size) / 2 },
        ...{ color: ink, align: 'center' }
      })
    );
  };
  const ring =
    circle(middle, DATE, RING, `fill="none" stroke="${accent}" stroke-width="3"`) +
    circle(middle, DATE, RING - 8, `fill="none" stroke="${accent}" stroke-width="1.5"`);
  const day = text && layOut(style, text.day, { width: 110, height: 100, largest: 104 });
  const whole: Place = { width: width - 100, height: 60, largest: 48, lines: 1 };
  return {
    svg: join(
      page(colors('invite-form-bg')),
      rect(
        ...([MARGIN, MARGIN, PREVIEW_WIDTH - 2 * MARGIN, PREVIEW_HEIGHT - 2 * MARGIN] as const),
        `fill="${colors('invite-bg')}"`
      ),
      rect(
        ...([inner.x, inner.y, inner.width, inner.height] as const),
        `fill="none" stroke="${ink}" stroke-width="2"`
      ),
      photo && photoIn(inner.x + 24, inner.y + 24, photo.width, photo.height),
      text && drawTitle(style, text.title, { x: middle, width: width - 110, color: ink }),
      weekday && month && day
        ? ring +
            drawText(style, day, {
              ...{ x: middle - 3, y: DATE - (CAPITALS * day.size) / 2 },
              ...{ color: accent, align: 'center' }
            }) +
            cell(weekday, middle - RING - 24 - side / 2) +
            cell(month, middle + RING + 24 + side / 2)
        : text &&
            drawText(style, layOut(style, text.date, whole), {
              ...{ x: middle, y: DATE - 20, color: ink, align: 'center' }
            }),
      !text &&
        `<g transform="translate(0 -133)">${ring}${rect(middle - 330, DATE, 220, 2, `fill="${ink}"`)}` +
          `${rect(middle + 110, DATE, 220, 2, `fill="${ink}"`)}</g>`
    ),
    photo
  };
};

/** Stands in the middle of the room above the date. */
function drawTitle(
  style: Style,
  title: string,
  { x, width, color }: { x: number; width: number; color: string }
): string {
  const [top, height] = [80, 264];
  const place = { width, height, largest: 128, comfortable: 56, leading: 1.04 };
  const block = layOut(style, title, place);
  return drawText(style, block, {
    ...{ x, y: top + (height - block.height) / 2, color, align: 'center' }
  });
}

const DRAWINGS: Record<Theme, Draw> = {
  plakat: drawPoster,
  papiergarten: drawGarden,
  briefkarte: drawCard
};

function draw(design: Design, text?: PreviewText, focus?: Focus): Drawing {
  const { svg, photo } = DRAWINGS[design.theme](colorsOf(design), text, focus);
  const size = `width="${PREVIEW_WIDTH}" height="${PREVIEW_HEIGHT}"`;
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" ${size}>${svg}</svg>`, photo };
}

/**
 * The picture of an invitation, with the photo of the host if `focus` is given. Undefined when the
 * font of the template does not have all letters: then the picture without text applies.
 */
export function drawPreview(design: Design, text: PreviewText, focus?: Focus): Drawing | undefined {
  const title = drawableText(design.theme, text.title);
  if (title === undefined) return undefined;
  return draw(design, { ...text, title }, focus);
}

/** The picture without text of a template. `ready-previews/` contains it for every design. */
export const drawReady = (design: Design): string => draw(design).svg;
