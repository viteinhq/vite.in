import type { Page } from '@playwright/test';

/** Everything that is wider than the page or than its own box, or that is cut off at a side. */
export async function findOverflow(page: Page, fontSize = '100%'): Promise<string[]> {
  await page.evaluate((size) => {
    document.documentElement.style.fontSize = size;
    return document.fonts.ready;
  }, fontSize);
  const outside = await page.evaluate(() => {
    const { clientWidth, scrollWidth } = document.documentElement;
    const found = [...document.body.querySelectorAll('*')].filter((element) => {
      if (element.closest('.visually-hidden, dialog, #svelte-announcer')) return;
      // A drawing ends at the edge of its picture. The picture itself has to fit.
      if (element instanceof SVGElement && element.ownerSVGElement) return;
      const { left, right } = element.getBoundingClientRect();
      const { overflowX } = getComputedStyle(element);
      const isCut = overflowX !== 'visible' && element.scrollWidth > element.clientWidth + 1;
      return left < -1 || right > clientWidth + 1 || isCut;
    });
    return [
      ...(scrollWidth > clientWidth ? [`page: ${scrollWidth}`] : []),
      ...found.map((element) => element.outerHTML.slice(0, 120))
    ];
  });
  // A text can also stick out of its own box.
  const wide = await page
    .locator('h1, h2, h3, p, legend, button, .face, strong')
    .evaluateAll((texts) =>
      texts
        .filter(
          (text) =>
            !text.closest('.visually-hidden, dialog') &&
            text.scrollWidth > text.clientWidth + 2 &&
            getComputedStyle(text).display !== 'inline'
        )
        .map((text) => text.outerHTML.slice(0, 120))
    );
  return [...outside, ...wide];
}
