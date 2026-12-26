import { expect, test } from 'vitest';
import { eventDateParts, formatEventDate, formatEventDay } from '#lib/event-time.ts';
import { THEMES, VARIANTS } from '#lib/ui/themes.ts';
import { drawPreview, drawReady, PHOTO } from './preview-drawing.ts';

const START = new Date('2027-06-12T16:00:00Z');
const designs = THEMES.flatMap((theme) => VARIANTS.map((variant) => ({ theme, variant })));
const textOf = (title: string, locale = 'de-CH') => ({
  title,
  date: formatEventDate(START, 'Europe/Zurich', locale),
  parts: eventDateParts(START, 'Europe/Zurich', locale),
  day: formatEventDay(START, 'Europe/Zurich', locale)
});

const idsOf = (svg: string) => [...svg.matchAll(/ id="([^"]*)"/g)].map(([, id]) => `#${id}`);

test.each(designs)('the drawing of $theme $variant contains shapes only', (design) => {
  for (const focus of [undefined, 'top'] as const) {
    const drawing = drawPreview(design, textOf('<image href="https://a.example"/> Party'), focus);
    const svg = drawing?.svg ?? '';
    // No text, no font and no address but the one of the photo.
    expect(svg.match(/<(text|tspan|script|foreignObject)\b|font|var\(|undefined|NaN/)).toBeNull();
    expect(svg.replace(' xmlns="http://www.w3.org/2000/svg"', '')).not.toContain('example');
    const links = [...svg.matchAll(/href="([^"]*)"/g)].map(([, link]) => link);
    expect(links.filter((link) => link === PHOTO)).toHaveLength(focus ? 1 : 0);
    // The others lead to a shape in the drawing itself.
    for (const link of links) expect([PHOTO, ...idsOf(svg)]).toContain(link);
    expect(drawing?.photo?.focus).toBe(focus);
  }
});

test('every design, title, date and photo makes another picture', () => {
  const all = designs.flatMap((design) => [
    drawReady(design),
    ...[textOf('Party'), textOf('Fest'), textOf('Party', 'en-GB')].flatMap((text) => [
      drawPreview(design, text)?.svg,
      drawPreview(design, text, 'center')?.svg
    ])
  ]);
  expect(new Set(all).size).toBe(designs.length * 7);
});

test('a title that the font cannot write has no picture, one with emojis does', () => {
  for (const design of designs) {
    expect(drawPreview(design, textOf('День рождения'))).toBeUndefined();
    expect(drawPreview(design, textOf('Party \u{1F389}'))?.svg).toBe(
      drawPreview(design, textOf('Party'))?.svg
    );
  }
});
