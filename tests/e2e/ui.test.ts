import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { THEMES } from '../../src/lib/ui/themes.ts';

const SAMPLES = '/dev/ui';
const invitation = (theme: string) => `${SAMPLES}/invitation?theme=${theme}`;
const CASES = `${SAMPLES}/cases`;
const FORMS = `${CASES}/forms`;
const ADDRESSES = [SAMPLES, CASES, FORMS, `${SAMPLES}/confirm`, ...THEMES.map(invitation)];
const MODES = ['light', 'dark'] as const;

test.use({ locale: 'de-CH' });

/** Waits until the components have their JavaScript. Playwright would otherwise be too fast. */
async function open(page: Page, address: string, javaScriptEnabled = true) {
  await page.goto(address);
  if (javaScriptEnabled && (await page.locator('input[type=number]').count()) > 0) {
    await page.getByRole('button', { name: 'Mehr: Erwachsene' }).first().waitFor();
  }
}

test.describe('accessibility', () => {
  test.skip(({ javaScriptEnabled }) => !javaScriptEnabled, 'axe needs JavaScript');

  const findViolations = async (page: Page) => {
    const { violations, passes } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(passes.map(({ id }) => id)).toContain('color-contrast');
    return violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html).join()}`);
  };

  for (const colorScheme of MODES) {
    for (const address of ADDRESSES) {
      test(`${address} has no known problem in ${colorScheme} mode`, async ({ page }) => {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await open(page, address);
        expect(await findViolations(page)).toEqual([]);
      });
    }

    test(`the open dialog has no known problem in ${colorScheme} mode`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await open(page, SAMPLES);
      await page.locator('[aria-haspopup=dialog]').click();
      await expect(page.getByRole('dialog', { name: 'Event löschen?' })).toBeVisible();
      expect(await findViolations(page)).toEqual([]);
    });
  }

  test('every control is reached with the tab key and shows its focus', async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const address of [SAMPLES, ...THEMES.map(invitation)]) {
      await open(page, address);
      const expected = await page.evaluate(() => {
        const forms = [...document.forms];
        const groups = new Set<string>();
        return [...document.querySelectorAll('a[href], button, input, select, textarea')].filter(
          (element) => {
            if (element.matches(':disabled, [type=hidden]') || element.closest('dialog')) return;
            if (!(element instanceof HTMLInputElement) || element.type !== 'radio') return true;
            // The tab key reaches a group of radio buttons once.
            const group = `${element.form ? forms.indexOf(element.form) : ''} ${element.name}`;
            return !groups.has(group) && groups.add(group);
          }
        ).length;
      });
      const reached = await page.evaluateHandle(() => new Set<Element>());
      // Date and time have several parts, so there are more steps than controls.
      for (let step = 0; step < expected * 4; step++) {
        await page.keyboard.press('Tab');
        const outline = await reached.evaluate((all) => {
          const element = document.activeElement;
          if (!element || element === document.body) return;
          all.add(element);
          const isRadio = element.matches('[type=radio]');
          const shown = isRadio ? element.nextElementSibling : element;
          const { outlineWidth, outlineStyle, outlineOffset, outlineColor } = getComputedStyle(
            shown ?? element
          );
          // The colour that `tokens.css` defines at this place. Its contrast has its own test.
          const sample = document.createElement('i');
          sample.style.color = 'var(--color-focus)';
          element.parentElement?.append(sample);
          const isFocusColor = outlineColor === getComputedStyle(sample).color;
          sample.remove();
          return `${outlineWidth} ${outlineStyle}, offset ${outlineOffset}, focus colour ${isFocusColor}`;
        });
        if (outline === undefined) break;
        expect(outline).toBe('3px solid, offset 3px, focus colour true');
      }
      expect(await reached.evaluate((all) => all.size), address).toBe(expected);
    }
  });

  test('the components work with the keyboard alone', async ({ page }) => {
    await open(page, invitation('plakat'));
    const { keyboard } = page;

    await page.getByRole('radio', { name: 'Ja' }).focus();
    await keyboard.press('ArrowRight');
    await expect(page.getByRole('radio', { name: 'Vielleicht' })).toBeChecked();

    const adults = page.getByRole('spinbutton', { name: 'Erwachsene' });
    await page.getByRole('button', { name: 'Mehr: Erwachsene' }).focus();
    await keyboard.press('Enter');
    await keyboard.press('Space');
    await expect(adults).toHaveValue('3');
    await expect(page.locator('[aria-live=polite]').first()).toHaveText('3');

    // At the limit, the button keeps the focus and changes nothing.
    const fewer = page.getByRole('button', { name: 'Weniger: Erwachsene' });
    await fewer.focus();
    for (let i = 0; i < 5; i++) await keyboard.press('Enter');
    await expect(adults).toHaveValue('0');
    await expect(fewer).toBeFocused();
    await expect(fewer).toHaveAttribute('aria-disabled', 'true');

    await open(page, SAMPLES);
    const opener = page.locator('[aria-haspopup=dialog]');
    await opener.focus();
    await keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
    await keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    await keyboard.press('Enter');
    await dialog.getByRole('button', { name: 'Abbrechen' }).press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(SAMPLES);
  });

  test('pressing Enter twice on the button of a dialog decides nothing', async ({ page }) => {
    await open(page, SAMPLES);
    const opener = page.locator('[aria-haspopup=dialog]');
    await opener.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(opener).toBeFocused();
    await expect(page).toHaveURL(SAMPLES);
  });

  test('a busy button does nothing', async ({ page }) => {
    await open(page, SAMPLES);
    const busy = page.getByRole('button', { name: 'Einen Moment' }).first();
    await expect(busy).toHaveAttribute('aria-disabled', 'true');
    const prevented = await busy.evaluate(
      (element) =>
        !element.dispatchEvent(new MouseEvent('click', { cancelable: true, bubbles: true }))
    );
    expect(prevented).toBe(true);
  });
});

test('no page needs anything that the Content-Security-Policy forbids', async ({
  page,
  javaScriptEnabled
}) => {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (/Content.Security.Policy/i.test(message.text())) violations.push(message.text());
  });
  for (const address of ADDRESSES) {
    const response = await page.goto(address, { waitUntil: 'networkidle' });
    const policy = response?.headers()['content-security-policy'];
    expect(policy).toContain("default-src 'none'");
    expect(policy).not.toContain('unsafe-inline');
    // Proves that the styles and fonts of the app have arrived.
    expect(await page.evaluate(() => document.styleSheets.length)).toBeGreaterThan(0);
  }
  if (javaScriptEnabled) {
    await open(page, SAMPLES);
    await page.locator('[aria-haspopup=dialog]').click();
    await expect(page.getByRole('dialog')).toBeVisible();
  }
  expect(violations).toEqual([]);
});

test('every control is at least 44 pixels wide and high', async ({ page, javaScriptEnabled }) => {
  for (const address of ADDRESSES) {
    await open(page, address, javaScriptEnabled);
    const sizes = await page
      .locator('a, button, input:not([type=hidden]), select, textarea')
      .evaluateAll((controls) =>
        controls
          .filter((control) => !control.closest('dialog'))
          .map((control) => ({ box: control.getBoundingClientRect(), html: control.outerHTML }))
          .map(({ box, html }) => ({ width: box.width, height: box.height, html }))
      );
    expect(sizes.length).toBeGreaterThan(2);
    expect(sizes.filter(({ width, height }) => width < 44 || height < 44)).toEqual([]);
  }
});

for (const width of [360, 768, 1280]) {
  for (const fontSize of ['100%', '200%']) {
    test(`nothing overflows at ${width} pixels and ${fontSize} font size`, async ({
      page,
      javaScriptEnabled
    }) => {
      await page.setViewportSize({ width, height: 800 });
      const long = THEMES.map((theme) => `${invitation(theme)}&long`);
      for (const address of [...ADDRESSES, ...long]) {
        await open(page, address, javaScriptEnabled);
        const outside = await page.evaluate((size) => {
          document.documentElement.style.fontSize = size;
          const { clientWidth, scrollWidth } = document.documentElement;
          const found = [...document.body.querySelectorAll('*')].filter((element) => {
            if (element.closest('.visually-hidden, dialog, #svelte-announcer')) return;
            const { left, right } = element.getBoundingClientRect();
            const { overflowX } = getComputedStyle(element);
            const isCut = overflowX !== 'visible' && element.scrollWidth > element.clientWidth + 1;
            return left < -1 || right > clientWidth + 1 || isCut;
          });
          return [
            ...(scrollWidth > clientWidth ? [`page: ${scrollWidth}`] : []),
            ...found.map((element) => element.outerHTML.slice(0, 120))
          ];
        }, fontSize);
        expect(outside, address).toEqual([]);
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
        expect(wide, address).toEqual([]);
      }
    });
  }
}

test('reply and counter are sent, with and without JavaScript', async ({
  page,
  javaScriptEnabled
}) => {
  await open(page, invitation('briefkarte'), javaScriptEnabled);
  await expect(page.getByRole('button', { name: /^(Mehr|Weniger):/ })).toHaveCount(
    javaScriptEnabled ? 4 : 0
  );
  await page.getByRole('radio', { name: 'Nein' }).check();
  await expect(page.getByRole('radio', { name: 'Nein' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Ja' })).not.toBeChecked();
  const adults = page.getByRole('spinbutton', { name: 'Erwachsene' });
  await adults.focus();
  await page.keyboard.press('ArrowUp');
  await page.getByRole('spinbutton', { name: 'Kinder' }).fill('4');
  await page.getByRole('textbox', { name: 'Dein Name' }).fill('Ada');
  await page.getByRole('button', { name: 'Antwort senden' }).click();
  await page.waitForURL(/status=/);
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({
    theme: 'briefkarte',
    status: 'no',
    name: 'Ada',
    adults: '2',
    children: '4'
  });
});

test('without JavaScript, a page replaces the dialog', async ({ page, javaScriptEnabled }) => {
  await open(page, SAMPLES, javaScriptEnabled);
  await page.locator('[aria-haspopup=dialog]').click();
  await expect(page.getByRole('dialog')).toHaveCount(javaScriptEnabled ? 1 : 0);
  await expect(page).toHaveURL(javaScriptEnabled ? SAMPLES : /\/dev\/ui\/confirm\??$/);
  await expect(page.getByRole('heading', { name: 'Event löschen?' })).toBeVisible();
});

test.describe('motion', () => {
  const countMoving = (page: Page) =>
    page.evaluate(() => {
      const times = [...document.querySelectorAll('*')].flatMap((element) =>
        [undefined, '::before', '::after'].map((pseudo) => {
          const { transitionDuration, animationName } = getComputedStyle(element, pseudo);
          return /[1-9]/.test(transitionDuration) || animationName !== 'none';
        })
      );
      return times.filter(Boolean).length + document.getAnimations().length;
    });

  test('there is none for people who prefer less of it', async ({ page, javaScriptEnabled }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, SAMPLES, javaScriptEnabled);
    // Proves that the test would notice motion.
    expect(await countMoving(page)).toBeGreaterThan(10);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const address of ADDRESSES) {
      await open(page, address, javaScriptEnabled);
      await page.getByRole('button').first().hover();
      expect(await countMoving(page), address).toBe(0);
    }
  });
});

test.describe('templates', () => {
  const change = (page: Page, theme: string) =>
    page.evaluate((name) => {
      for (const element of document.querySelectorAll('[data-theme]')) {
        element.setAttribute('data-theme', name);
      }
    }, theme);
  const markup = (page: Page) =>
    page.evaluate(() => {
      const body = document.body.cloneNode(true) as HTMLElement;
      for (const element of body.querySelectorAll('[data-theme]')) {
        element.removeAttribute('data-theme');
      }
      return body.outerHTML;
    });

  test('data-theme alone changes how the same invitation looks', async ({
    page,
    javaScriptEnabled
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, invitation('plakat'), javaScriptEnabled);
    const before = await markup(page);
    const pictures = new Set<string>();
    for (const theme of THEMES) {
      await change(page, theme);
      await page.evaluate(() => document.fonts.ready);
      pictures.add(
        (await page.locator('article').screenshot({ caret: 'initial' })).toString('base64')
      );
    }
    expect(pictures.size).toBe(THEMES.length);
    expect(await markup(page)).toBe(before);
  });

  test('dark mode does not change an invitation', async ({ page, javaScriptEnabled }) => {
    const readColors = () =>
      page.locator('[data-theme], [data-theme] *').evaluateAll((elements) =>
        elements.flatMap((element) =>
          [undefined, '::before', '::after', '::placeholder'].map((pseudo) => {
            const style = getComputedStyle(element, pseudo);
            const { color, backgroundColor, borderColor, outlineColor, colorScheme } = style;
            const values = [color, backgroundColor, borderColor, outlineColor, colorScheme];
            return `${element.tagName}${pseudo ?? ''}: ${values.join(' | ')}`;
          })
        )
      );
    const backgrounds = new Set<string>();
    for (const theme of THEMES) {
      const colors: string[][] = [];
      for (const colorScheme of MODES) {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await open(page, invitation(theme), javaScriptEnabled);
        colors.push(await readColors());
        // Proves that the browser really uses this mode: the page behind the invitation changes.
        backgrounds.add(
          await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)
        );
      }
      expect(colors[0]?.length).toBeGreaterThan(100);
      expect(colors[1], theme).toEqual(colors[0]);
    }
    expect(backgrounds.size).toBe(2);
  });

  const FONTS = {
    plakat: ['archivo'],
    papiergarten: ['bricolage-grotesque'],
    briefkarte: ['bodoni-moda', 'instrument-sans']
  };
  for (const theme of THEMES) {
    test(`${theme} loads only its own fonts, and only from its own server`, async ({
      page,
      baseURL,
      javaScriptEnabled
    }) => {
      const loaded = new Set<string>();
      const origins = new Set<string>();
      page.on('request', (request) => {
        const { origin, pathname } = new URL(request.url());
        origins.add(origin);
        const font = /([a-z-]+?)-(latin|vietnamese|math|symbols)[\w-]*\.[\w-]+\.woff2$/.exec(
          pathname
        );
        if (font?.[1]) loaded.add(font[1]);
        else if (request.resourceType() === 'font') loaded.add(pathname);
      });
      await page.goto(invitation(theme), { waitUntil: 'networkidle' });
      if (javaScriptEnabled) await page.keyboard.press('Tab');
      await page.getByRole('button', { name: 'English' }).click();
      await page.waitForLoadState('networkidle');
      expect([...loaded].sort()).toEqual(FONTS[theme]);
      expect([...origins]).toEqual([baseURL]);
    });
  }

  test('text is readable before a font has arrived', async ({ page }) => {
    await page.goto(SAMPLES);
    const displays = await page.evaluate(() => [
      ...new Set([...document.fonts].map(({ display }) => display))
    ]);
    expect(displays).toEqual(['swap']);
  });

  test('Bodoni Moda is never smaller than 24 pixels', async ({ page }) => {
    for (const suffix of ['', '&long']) {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(invitation('briefkarte') + suffix);
      const sizes = await page.locator('body *').evaluateAll((elements) =>
        elements
          .map((element) => getComputedStyle(element))
          .filter(({ fontFamily }) => fontFamily.startsWith('"Bodoni'))
          .map(({ fontSize }) => parseFloat(fontSize))
      );
      expect(sizes.length).toBeGreaterThan(1);
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(24);
    }
  });
});

test('every button and field has a visible edge', async ({ page, javaScriptEnabled }) => {
  await open(page, SAMPLES, javaScriptEnabled);
  const edges = await page
    .locator('main :is(button, input:not([type=radio], [type=hidden]), select, textarea, .face)')
    .evaluateAll((elements) =>
      elements
        .filter((element) => {
          const { borderStyle, borderWidth } = getComputedStyle(element);
          return borderStyle === 'none' || parseFloat(borderWidth) < 2;
        })
        .map((element) => element.outerHTML.slice(0, 120))
    );
  expect(edges).toEqual([]);
});

test('the three replies stand side by side on a small phone, each in one line', async ({
  page
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  for (const theme of THEMES) {
    await page.goto(invitation(theme));
    await page.evaluate(() => document.fonts.ready);
    const boxes = await page
      .locator('.face')
      .evaluateAll((faces) =>
        faces
          .map((face) => face.getBoundingClientRect())
          .map(({ top, height }) => ({ top, height }))
      );
    expect(boxes).toHaveLength(3);
    expect(new Set(boxes.map(({ top }) => top)).size, theme).toBe(1);
    expect(
      boxes.map(({ height }) => height),
      theme
    ).toEqual([52, 52, 52]);
  }
});

test('a choice changes no line, also with forced colours', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  for (const theme of THEMES) {
    await page.goto(invitation(theme));
    await page.evaluate(() => document.fonts.ready);
    for (let width = 320; width <= 400; width += 2) {
      await page.setViewportSize({ width, height: 800 });
      const words = page.locator('.face');
      const heights = () =>
        words.evaluateAll((faces) => faces.map((face) => face.getBoundingClientRect().height));
      for (const index of [0, 1, 2]) {
        await page.locator('input[type=radio]').nth(index).check();
        // The thicker border shows the choice, because the colour of the surface is not certain.
        await expect(words.nth(index)).toHaveCSS('border-top-width', '4px');
        expect(await heights(), `${theme}, ${width} pixels, reply ${index}`).toEqual([52, 52, 52]);
      }
    }
  }
});

test('every reply has a reserve, also where letters are a little wider', async ({ page }) => {
  // Some systems give every letter a width of whole pixels. So the reserve counts from the width
  // that a word has when each of its letters is rounded up, about 5 pixels for the longest one.
  for (const forcedColors of ['none', 'active'] as const) {
    await page.emulateMedia({ forcedColors });
    for (const theme of THEMES) {
      await page.goto(invitation(theme));
      await page.evaluate(() => document.fonts.ready);
      // The longest word, with the thicker border of a choice in forced colours.
      await page.locator('input[type=radio]').nth(1).check();
      for (const invalid of [false, true]) {
        await page
          .locator('fieldset:has(.face)')
          .evaluate((group, on) => group.classList.toggle('invalid', on), invalid);
        await expect(page.locator('.face').first()).toHaveCSS(
          'border-top-width',
          invalid ? '4px' : '2px'
        );
        for (let width = 320; width <= 400; width += 2) {
          await page.setViewportSize({ width, height: 800 });
          const faces = await page.locator('.face').evaluateAll((elements) =>
            elements.map((face) => {
              const text = [...face.childNodes].find((node) => node instanceof Text);
              if (!text) throw new Error('The word is missing');
              const range = document.createRange();
              let word = 0;
              for (let index = 0; index < text.length; index++) {
                range.setStart(text, index);
                range.setEnd(text, index + 1);
                word += Math.ceil(range.getBoundingClientRect().width - 0.01);
              }
              const style = getComputedStyle(face);
              const { width, height } = face.getBoundingClientRect();
              const sides = [
                ...[style.paddingLeft, style.paddingRight],
                ...[style.borderLeftWidth, style.borderRightWidth]
              ].map(parseFloat);
              return { height, reserve: sides.reduce((room, side) => room - side, width) - word };
            })
          );
          const place = `${theme}, ${width} pixels, ${forcedColors}, invalid: ${invalid}`;
          expect(
            faces.map(({ height }) => height),
            place
          ).toEqual([52, 52, 52]);
          expect(Math.min(...faces.map(({ reserve }) => reserve)), place).toBeGreaterThanOrEqual(3);
        }
      }
    }
  }
});

test('a number field keeps its width when the scripts arrive', async ({
  page,
  javaScriptEnabled
}) => {
  let release = () => {};
  const measured = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\.js$/, async (route) => {
    await measured;
    await route.continue();
  });
  await page.goto(invitation('plakat'), { waitUntil: 'commit' });
  const field = page.locator('input[type=number]').first();
  const width = () => field.evaluate((input) => input.getBoundingClientRect().width);
  await expect.poll(width).toBe(javaScriptEnabled ? 52 : 72);
  release();
  if (!javaScriptEnabled) return;
  await page.getByRole('button', { name: 'Mehr: Erwachsene' }).waitFor();
  expect(await width()).toBe(52);
});

for (const locale of ['de-CH', 'en-GB']) {
  test.describe(`the reply choice in ${locale}`, () => {
    test.use({ locale });

    test('has room for its tick, and no word moves when the choice changes', async ({ page }) => {
      for (const address of [FORMS, ...THEMES.map(invitation)]) {
        for (const [width, fontSize] of [
          [320, '100%'],
          [360, '100%'],
          [1280, '100%'],
          [320, '200%'],
          [360, '200%']
        ] as const) {
          await page.setViewportSize({ width, height: 800 });
          await page.goto(address);
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = size;
            return document.fonts.ready;
          }, fontSize);
          const radios = page.locator('input[type=radio]');
          await expect(radios).toHaveCount(3);
          const wordsAndTick = (index: number) =>
            page.locator('.face').evaluateAll((faces, checked) => {
              const words = faces.map((face) => {
                const range = document.createRange();
                range.selectNodeContents(face);
                const { left, right, top, bottom } = range.getBoundingClientRect();
                // Within its own box, because the page may scroll.
                const box = face.getBoundingClientRect();
                return {
                  left: Math.round(left - box.left),
                  right: Math.round(right - box.left),
                  top: Math.round(top - box.top),
                  bottom: Math.round(bottom - box.top)
                };
              });
              const face = faces[checked];
              if (!face?.parentElement) throw new Error('The choice is missing');
              // The tick is a box that is turned by 45 degrees around its centre.
              const style = getComputedStyle(face, '::after');
              const [w, h] = [parseFloat(style.width), parseFloat(style.height)];
              const { width: boxWidth, height: boxHeight } = face.getBoundingClientRect();
              const x = boxWidth - parseFloat(style.right) - w / 2;
              const y = parseFloat(style.top) + h / 2;
              const reach = (w + h) / 2 / Math.SQRT2;
              const word = words[checked];
              const gap = word && Math.max(word.top - (y + reach), x - reach - word.right);
              // Its outermost point has to stay on the surface, also in a round corner.
              const radius = Math.min(
                parseFloat(getComputedStyle(face).borderTopRightRadius),
                boxHeight / 2
              );
              const tip = { x: x + reach, y: y - (h - w) / 2 / Math.SQRT2 };
              const fromCentre = Math.hypot(
                Math.max(0, tip.x - (boxWidth - radius)),
                Math.max(0, radius - tip.y)
              );
              const inside = y - reach >= 0 && tip.x <= boxWidth && fromCentre <= radius;
              return { words, gap, inside };
            }, index);

          const before: unknown[] = [];
          for (const index of [0, 1, 2]) {
            await radios.nth(index).check();
            const { words, gap, inside } = await wordsAndTick(index);
            const place = `${address}, ${width} pixels, ${fontSize}, reply ${index + 1}`;
            expect(gap, place).toBeGreaterThanOrEqual(1);
            expect(inside, place).toBe(true);
            before.push(words);
            expect(words, place).toEqual(before[0]);
          }
        }
      }
    });
  });
}

test('an error is part of the description of its field', async ({ page, javaScriptEnabled }) => {
  await open(page, SAMPLES, javaScriptEnabled);
  const hint = 'Freiwillig. Nur der Gastgeber sieht sie.';
  const invalid = (role: 'textbox' | 'combobox' | 'spinbutton' | 'radiogroup', name: string) =>
    page.getByRole(role, { name }).and(page.locator('[aria-invalid=true]'));
  await expect(invalid('textbox', 'Dein Name')).toHaveAccessibleDescription(
    'Bitte gib deinen Namen an.'
  );
  await expect(invalid('textbox', 'Nachricht')).toHaveAccessibleDescription(
    `${hint} Die Nachricht ist zu lang.`
  );
  await expect(invalid('combobox', 'Wer nicht antwortet')).toHaveAccessibleDescription(
    'Bitte wähle eine Möglichkeit.'
  );
  await expect(invalid('spinbutton', 'Erwachsene')).toHaveAccessibleDescription(
    `${hint} Höchstens 10 Personen.`
  );
  await expect(invalid('radiogroup', 'Bist du dabei?')).toHaveAccessibleDescription(
    'Bitte wähle eine Antwort.'
  );
  for (const name of ['date-error', 'time-error']) {
    await expect(page.locator(`[name=${name}]`)).toHaveAccessibleDescription(
      'Der Beginn liegt in der Vergangenheit.'
    );
  }
  // Without an error, the group says neither that it is invalid nor describes one.
  const valid = page.getByRole('radiogroup', { name: 'Bist du dabei?' }).first();
  await expect(valid).not.toHaveAttribute('aria-invalid');
  await expect(valid).toHaveAccessibleDescription('');
});

test('a required field stops an empty form', async ({ page, javaScriptEnabled }) => {
  await open(page, CASES, javaScriptEnabled);
  await page.getByRole('button', { name: 'Antwort senden' }).click();
  await expect(page.getByRole('textbox', { name: 'Nachricht' })).toBeFocused();
  await expect(page).toHaveURL(CASES);

  await open(page, SAMPLES, javaScriptEnabled);
  const first = page.locator('[name=adults]').first();
  await expect(first).toHaveJSProperty('required', true);
  await first.fill('');
  expect(await first.evaluate((field: HTMLInputElement) => field.validity.valueMissing)).toBe(true);

  await page.goto(FORMS);
  for (const name of ['date', 'time', 'reply'] as const) {
    const field = page.locator(`[name=${name}]`).first();
    if (name === 'time') await page.locator('[name=date]').fill('2027-07-03');
    await formOf(page, name).getByRole('button', { name: 'Antwort senden' }).click();
    await expect(field).toBeFocused();
    await expect(page).toHaveURL(FORMS);
  }
});

const formOf = (page: Page, name: string) =>
  page.locator('form').filter({ has: page.locator(`[name=${name}]`) });

for (const way of ['a direct visit', 'a link inside the app'] as const) {
  test(`a value that is not among the options chooses nothing after ${way}`, async ({
    page,
    javaScriptEnabled
  }) => {
    const errors: Error[] = [];
    page.on('pageerror', (error) => errors.push(error));
    if (way === 'a direct visit') {
      await page.goto(FORMS, { waitUntil: 'networkidle' });
    } else {
      await open(page, CASES, javaScriptEnabled);
      await page.evaluate(() => Object.assign(window, { stayed: true }));
      await page.getByRole('link', { name: 'Einladung ansehen' }).click();
      await page.waitForURL(FORMS);
      // The page was not loaded again, so the browser alone has created the fields.
      expect(await page.evaluate(() => 'stayed' in window)).toBe(javaScriptEnabled);
    }

    for (const name of ['required', 'optional']) {
      const select = page.locator(`[name=${name}]`);
      await expect(select).toHaveValue('');
      expect(
        await select.evaluate((field: HTMLSelectElement) => field.selectedOptions[0]?.text ?? '')
      ).toBe('');
    }

    // The empty choice does not make the field look disabled.
    const colors = await page
      .locator('.select')
      .evaluateAll((fields) => fields.map((field) => getComputedStyle(field, '::after').color));
    expect(colors).toHaveLength(3);
    expect(new Set(colors).size).toBe(1);

    const send = (name: string) =>
      formOf(page, name).getByRole('button', { name: 'Antwort senden' }).click();
    await send('required');
    await expect(page.locator('[name=required]')).toBeFocused();
    await expect(page).toHaveURL(FORMS);
    await page.locator('[name=required]').selectOption('no');
    await send('required');
    await page.waitForURL(`${FORMS}?required=no`);

    // Nothing is chosen, so nothing is sent. Without any value, the first option applies.
    await send('optional');
    await page.waitForURL(`${FORMS}?equal=open`);
    expect(errors).toEqual([]);
  });
}

test('a choice instead of an unknown value stays when the scripts arrive later', async ({
  page,
  javaScriptEnabled
}) => {
  let release = () => {};
  const chosen = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\.js$/, async (route) => {
    await chosen;
    await route.continue();
  });
  await page.goto(FORMS, { waitUntil: 'commit' });
  await page.locator('[name=required]').selectOption('no');
  release();
  if (javaScriptEnabled) await page.waitForLoadState('networkidle');
  await expect(page.locator('[name=required]')).toHaveValue('no');
  await expect(page.locator('[name=optional]')).toHaveValue('');
});

test('options with an equal value are all shown', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.goto(FORMS, { waitUntil: 'networkidle' });
  await expect(page.locator('[name=equal] option')).toHaveCount(3);
  expect(errors).toEqual([]);
});

const TYPED = {
  text: 'Grace',
  message: 'Ich komme später',
  silence: 'late',
  reply: 'no',
  adults: '5',
  date: '2027-07-03',
  time: '19:30'
};
const CLEARED = { ...TYPED, text: '', adults: '', date: '', time: '' };

for (const address of [CASES, `${CASES}?filled`]) {
  // The text area may only be empty when the server has given a value, else it is required.
  const message = address === CASES ? TYPED.message : '';
  for (const [what, entered] of [
    ['typed', TYPED],
    ['typed and cleared', { ...CLEARED, message }]
  ] as const) {
    test(`what a guest has ${what} before the scripts arrive stays on ${address}`, async ({
      page,
      javaScriptEnabled
    }) => {
      // The scripts arrive exactly when the form is filled in, however fast the computer is.
      let release = () => {};
      const filledIn = new Promise<void>((resolve) => (release = resolve));
      await page.route(/\.js$/, async (route) => {
        await filledIn;
        await route.continue();
      });
      await page.goto(address, { waitUntil: 'commit' });

      const field = (name: string) => page.locator(`[name=${name}]`);
      const visible = async () => ({
        ...Object.fromEntries(
          await Promise.all(
            ['text', 'message', 'silence', 'adults', 'date', 'time'].map(
              async (name) => [name, await field(name).inputValue()] as const
            )
          )
        ),
        reply: await page.locator('[name=reply]:checked').inputValue()
      });
      for (const name of ['text', 'message', 'adults', 'date', 'time'] as const) {
        await field(name).fill(TYPED[name]);
        await field(name).fill(entered[name]);
      }
      await field('silence').selectOption(entered.silence);
      await page.getByRole('radio', { name: 'Nein' }).check();

      const more = page.getByRole('button', { name: 'Mehr: Erwachsene' });
      await expect(more).toHaveCount(0);
      release();
      let expected: Record<string, string> = entered;
      if (javaScriptEnabled) {
        await more.click();
        expected = { ...entered, adults: String(Number(entered.adults) + 1) };
      }
      expect(await visible()).toEqual(expected);
      await page.getByRole('button', { name: 'Antwort senden' }).click();
      await page.waitForURL(/reply=no/);
      expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual(expected);
    });
  }
}

for (const [name, address, first, then, expected] of [
  ['text', `${CASES}?filled`, 'ControlOrMeta+a', 'Bob', 'Bob'],
  ['message', `${CASES}?filled`, 'ControlOrMeta+a', 'Bob', 'Bob'],
  ['adults', `${CASES}?filled`, 'ControlOrMeta+a', '7', '7'],
  // The date and the time are half entered when the scripts arrive. The language of the browser
  // itself decides whether the day or the month comes first, so here both are the same.
  ['date', CASES, '1', '1112027', '2027-11-11'],
  ['time', CASES, '1', '930', '19:30']
] as const) {
  test(`somebody can enter ${name} while the scripts arrive`, async ({
    page,
    javaScriptEnabled
  }) => {
    let release = () => {};
    const begun = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\.js$/, async (route) => {
      await begun;
      await route.continue();
    });
    await page.goto(address, { waitUntil: 'commit' });
    const field = page.locator(`[name=${name}]`);
    await field.focus();
    await page.keyboard.press(first);
    release();
    if (javaScriptEnabled) await page.getByRole('button', { name: 'Mehr: Erwachsene' }).waitFor();
    await page.keyboard.type(then);
    await expect(field).toHaveValue(expected);
  });
}

// The server has already filled in these fields. A part of each one is empty when the scripts
// arrive, and the rest has to stay. Day and month get the same number, so their order is not
// important.
for (const [name, before, then, expected] of [
  ['date', ['Backspace', 'ArrowRight', 'Backspace', 'ArrowLeft'], '1111', '2027-11-11'],
  ['time', ['ArrowRight', 'Backspace'], '45', '18:45']
] as const) {
  test(`somebody can correct a part of the ${name} while the scripts arrive`, async ({
    page,
    javaScriptEnabled
  }) => {
    let release = () => {};
    const begun = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\.js$/, async (route) => {
      await begun;
      await route.continue();
    });
    await page.goto(`${CASES}?filled`, { waitUntil: 'commit' });
    const field = page.locator(`[name=${name}]`);
    await field.focus();
    for (const key of before) await page.keyboard.press(key);
    await expect(field).toHaveValue('');
    release();
    if (javaScriptEnabled) await page.getByRole('button', { name: 'Mehr: Erwachsene' }).waitFor();
    await page.keyboard.type(then);
    await expect(field).toHaveValue(expected);
    await page.getByRole('button', { name: 'Antwort senden' }).click();
    await page.waitForURL((url) => url.searchParams.get(name) === expected);
  });
}

test('the values of the server and the first option apply when nobody changes them', async ({
  page,
  javaScriptEnabled
}) => {
  await open(page, `${CASES}?filled`, javaScriptEnabled);
  await page.getByRole('button', { name: 'Antwort senden' }).click();
  await page.waitForURL(/text=/);
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({
    text: 'Ada',
    message: 'Bis bald',
    silence: 'no',
    reply: 'maybe',
    adults: '3',
    date: '2027-06-12',
    time: '18:00'
  });
  await open(page, CASES, javaScriptEnabled);
  await expect(page.locator('[name=silence]')).toHaveValue('open');
  await expect(page.locator('[name=adults]')).toHaveValue('0');
});

test('equal lines and labels are all shown', async ({ page, javaScriptEnabled }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await open(page, CASES, javaScriptEnabled);
  await expect(page.locator('.when').getByText('18 Uhr')).toHaveCount(2);
  await expect(page.locator('.key-figure li')).toHaveText(['1 vielleicht', '1 vielleicht']);
  expect(errors).toEqual([]);
});

test('the colours behind a text are also printed', async ({ page }) => {
  await page.emulateMedia({ media: 'print' });
  await page.goto(invitation('plakat'));
  const adjusted = await page
    .locator('[data-surface], [data-surface] *')
    .evaluateAll((elements) =>
      elements.map((element) => getComputedStyle(element).printColorAdjust)
    );
  expect(adjusted.length).toBeGreaterThan(20);
  expect(new Set(adjusted)).toEqual(new Set(['exact']));
});
