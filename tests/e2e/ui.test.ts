import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { THEMES } from '../../src/lib/ui/themes.ts';

const SAMPLES = '/dev/ui';
const invitation = (theme: string) => `${SAMPLES}/invitation?theme=${theme}`;
const ADDRESSES = [SAMPLES, `${SAMPLES}/confirm`, ...THEMES.map(invitation)];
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
          const { outlineWidth, outlineStyle, outlineOffset } = getComputedStyle(shown ?? element);
          return `${outlineWidth} ${outlineStyle}, offset ${outlineOffset}`;
        });
        if (outline === undefined) break;
        expect(outline).toBe('3px solid, offset 3px');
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
    await expect(dialog.locator(':focus')).toHaveCount(1);
    await keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    await keyboard.press('Enter');
    await dialog.getByRole('button', { name: 'Abbrechen' }).press('Enter');
    await expect(dialog).toBeHidden();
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
    page.evaluate(() =>
      document.body.innerHTML.replace(/data-theme="[^"]*"|<script[\s\S]*?<\/script>/g, '')
    );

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
