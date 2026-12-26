import { inflateSync } from 'node:zlib';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import jsQR from 'jsqr';
import sharp from 'sharp';
import type { NewEvent } from '#lib/server/db/events.ts';
import { THEMES } from '../../src/lib/ui/themes.ts';
import DE from '../../messages/de-CH.json' with { type: 'json' };
import EN from '../../messages/en-GB.json' with { type: 'json' };
import { change, createEvent, refuseChanges, start } from './event.ts';
import { findOverflow } from './overflow.ts';

test.describe.configure({ mode: 'parallel' });

const hasScripts = () => test.info().project.use.javaScriptEnabled !== false;
const settle = async (page: Page) => {
  if (hasScripts()) await expect(page.locator('#svelte-announcer')).toHaveCount(1);
};
const START = new Date('2099-06-12T16:00:00Z');
/** On another day, so that the card shows two dates. */
const END = new Date(START.getTime() + 30 * 60 * 60 * 1000);
const LONG = {
  title:
    'Grosses Sommerfest zum Geburtstag von Alexandra und zur Einweihung des neuen Gartenhauses am schönen See bei Rapperswil!',
  locationName: 'Gemeinschaftsgarten und Kulturzentrum am Seeufer gleich hinter der alten Mühle!',
  address: 'Lange Strasse 1234, Hinterhaus, zweiter Stock links, '.repeat(10).slice(0, 500)
};
/** Opens the page of the host. Returns the full addresses, which no assertion may print. */
const open = async (page: Page, values: Partial<NewEvent> = {}) => {
  const event = await createEvent({ theme: 'plakat', startsAt: START, ...values });
  await page.goto(event.hostLink);
  await settle(page);
  const { origin } = new URL(page.url());
  return {
    invitation: origin + event.invitation,
    path: event.invitation,
    token: event.hostLink.slice('/h/'.length)
  };
};
const whatsApp = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const textOf = async (page: Page, name: string) =>
  new URL((await whatsApp(page, name).getAttribute('href')) ?? '').searchParams.get('text');

test.describe('the section to share', () => {
  test.use({ locale: 'de-CH', viewport: { width: 360, height: 740 } });

  test('offers the message in the language of the event', async ({ page }) => {
    const foreign: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).hostname !== 'localhost') foreign.push(request.url());
    });
    const { invitation, token } = await open(page, { locale: 'en-GB', title: 'Garden party' });
    const link = whatsApp(page, DE.share_whatsapp);
    await expect(link).toHaveAttribute('rel', 'noreferrer');
    const href = (await link.getAttribute('href')) ?? '';
    expect(href.startsWith('https://wa.me/?text=')).toBe(true);
    expect(href.includes(token)).toBe(false);
    expect(await textOf(page, DE.share_whatsapp)).toBe(
      `You are invited: Garden party\nFriday, 12 June 2099, 18:00\nAll the details and your reply:\n${invitation}`
    );
    // The address can be selected, also without a button.
    await expect(page.getByRole('link', { name: invitation, exact: true })).toBeVisible();
    // Nothing connects to WhatsApp before a click.
    expect(foreign).toEqual([]);
  });

  test('buttons that need scripts are only there with them', async ({ page }) => {
    await open(page);
    const count = hasScripts() ? 1 : 0;
    await expect(page.getByRole('button', { name: DE.share_copy })).toHaveCount(count);
    await expect(page.getByLabel(DE.share_message)).toHaveCount(count);
    if (!hasScripts()) {
      await expect(page.getByRole('button', { name: DE.share_menu })).toHaveCount(0);
    }
  });

  test('the link of the host stands in its own section, with its e-mail', async ({ page }) => {
    const { token, invitation } = await open(page, { title: 'Fest & mehr?' });
    await expect(page.getByText(DE.host_link_text)).toBeVisible();
    const mail = page.getByRole('link', { name: DE.host_link_mail });
    const { protocol, pathname, searchParams } = new URL((await mail.getAttribute('href')) ?? '');
    expect([protocol, pathname]).toEqual(['mailto:', '']);
    expect([...searchParams.keys()]).toEqual(['subject', 'body']);
    expect(searchParams.get('subject')).toBe('Mein Gastgeberlink für «Fest & mehr?»');
    expect(searchParams.get('body')?.endsWith(`/h/${token}`)).toBe(true);
    await expect(page.getByText(DE.host_link_mail_hint)).toBeVisible();
    // Between the two sections stands everything about the responses.
    const [guests, own] = [
      await page.getByRole('link', { name: invitation, exact: true }).boundingBox(),
      await mail.boundingBox()
    ];
    expect((own?.y ?? 0) - (guests?.y ?? 0)).toBeGreaterThan(600);
  });

  test('with scripts, the host copies the link and changes the message', async ({
    page,
    context
  }) => {
    test.skip(!hasScripts(), 'needs scripts');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const { invitation, token } = await open(page);
    await page.getByRole('button', { name: DE.share_copy }).click();
    await expect(page.getByRole('status').filter({ hasText: DE.share_copied })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(invitation);

    const field = page.getByLabel(DE.share_message);
    await field.fill('Komm! 100 % & \u{1F389}');
    expect(await textOf(page, DE.share_whatsapp)).toBe(`Komm! 100 % & \u{1F389}\n${invitation}`);

    // The link of the host never becomes part of the message, however it is written.
    for (const secret of [token, `/h/${token}`, token.split('').join(' '), encodeURI(token)]) {
      await field.fill(`Komm! ${secret}`);
      await expect(page.getByText(DE.share_message_secret)).toBeVisible();
      await expect(whatsApp(page, DE.share_whatsapp)).toHaveCount(0);
      await expect(page.getByRole('button', { name: DE.share_menu })).toHaveCount(0);
      await field.fill('Komm!');
      await expect(whatsApp(page, DE.share_whatsapp)).toHaveCount(1);
    }
  });

  test('with scripts, the menu of the device gets the same message', async ({ page }) => {
    test.skip(!hasScripts(), 'needs scripts');
    await page.addInitScript(() => {
      const shared: unknown[] = [];
      Object.assign(window, { shared });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: (data: unknown) => {
          shared.push(data);
          return shared.length === 1
            ? Promise.resolve()
            : Promise.reject(new DOMException('', shared.length === 2 ? 'AbortError' : 'Other'));
        }
      });
    });
    const { invitation } = await open(page);
    await page.getByLabel(DE.share_message).fill('Komm!');
    const button = page.getByRole('button', { name: DE.share_menu });
    await button.click();
    expect(await page.evaluate(() => (window as unknown as { shared: unknown }).shared)).toEqual([
      { text: `Komm!\n${invitation}` }
    ]);
    // Closing the menu says nothing, a failure does.
    await button.click();
    await expect(page.getByText(DE.share_failed)).toHaveCount(0);
    await button.click();
    await expect(page.getByText(DE.share_failed)).toBeVisible();
  });

  test('a message in the title never contains the link of the host', async ({ page }) => {
    const { token, path } = await open(page);
    await change(path, { title: token.split('').join('\u200b') });
    await page.reload();
    const text = (await textOf(page, DE.share_whatsapp)) ?? '';
    expect(text.replace(/[^\w-]/g, '').includes(token)).toBe(false);
    expect(text).toContain('2099');
  });

  test('keeps a changed message when the host closes and opens the responses', async ({ page }) => {
    test.skip(!hasScripts(), 'needs scripts');
    await open(page);
    const field = page.getByLabel(DE.share_message);
    await field.fill('Komm bitte!');
    for (const [name, state] of [
      [DE.host_close, DE.host_closed],
      [DE.host_reopen, DE.host_open]
    ] as const) {
      await page.getByRole('button', { name, exact: true }).click();
      await expect(page.locator('#state')).toHaveText(state);
      await expect(field).toHaveValue('Komm bitte!');
    }
  });

  test('says so when the event has begun before the host closes the responses', async ({
    page
  }) => {
    const { path } = await open(page);
    if (hasScripts()) await page.getByLabel(DE.share_message).fill('Komm bitte!');
    await start(path);
    await page.getByRole('button', { name: DE.host_close, exact: true }).click();
    const notice = page.locator('.state .notice');
    await expect(notice).toContainText(DE.host_ended);
    await expect(notice).toBeFocused();
    // Nothing on the page still says that guests can respond.
    await expect(page.getByText(DE.host_open)).toHaveCount(0);
    await expect(page.getByRole('button', { name: DE.host_close })).toHaveCount(0);
    await expect(page.getByRole('link', { name: DE.edit_title })).toHaveCount(0);
    if (hasScripts()) await expect(page.getByLabel(DE.share_message)).toHaveValue('Komm bitte!');
  });

  test('with scripts, everything stays when closing gets no answer', async ({ page }) => {
    test.skip(!hasScripts(), 'Without scripts, the browser shows a page of its own');
    await open(page);
    await page.getByLabel(DE.share_message).fill('Komm bitte!');
    const close = page.getByRole('button', { name: DE.host_close, exact: true });
    const notice = page.getByRole('alert');
    for (const answer of [
      (route: Route) => route.abort('connectionreset'),
      (route: Route) =>
        route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>502</h1>' })
    ]) {
      await page.route('**/host?/close', answer);
      await close.click();
      await expect(notice).toContainText(DE.host_connection);
      await expect(notice).toBeFocused();
      await expect(page.getByLabel(DE.share_message)).toHaveValue('Komm bitte!');
      await page.unroute('**/host?/close');
    }
    // The next try works, and the message is gone.
    await close.click();
    await expect(page.locator('#state')).toHaveText(DE.host_closed);
    await expect(page.locator('#state')).toBeFocused();
    await expect(notice).toHaveCount(0);
    await expect(page.getByLabel(DE.share_message)).toHaveValue('Komm bitte!');
  });

  test('with scripts, the state is right even when the page cannot load it anew', async ({
    page
  }) => {
    test.skip(!hasScripts(), 'Without scripts, the browser loads the whole page');
    await open(page);
    await page.getByLabel(DE.share_message).fill('Komm bitte!');
    await page.route('**/host/__data.json*', (route) => route.abort('connectionreset'));
    for (const [name, state, next] of [
      [DE.host_close, DE.host_closed, DE.host_reopen],
      [DE.host_reopen, DE.host_open, DE.host_close]
    ] as const) {
      await page.getByRole('button', { name, exact: true }).click();
      await expect(page.locator('#state')).toHaveText(state);
      await expect(page.locator('#state')).toBeFocused();
      await expect(page.getByRole('button', { name: next, exact: true })).toBeVisible();
    }
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByLabel(DE.share_message)).toHaveValue('Komm bitte!');
  });

  test('with scripts, a double click closes the responses once', async ({ page }) => {
    test.skip(!hasScripts(), 'Without scripts, the browser sends one form at a time');
    await open(page);
    let requests = 0;
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    await page.route('**/host?/close', async (route) => {
      requests += 1;
      if (requests > 1) return route.abort('connectionreset');
      await answered;
      return route.continue();
    });
    const button = page.locator('.state button');
    await button.dblclick();
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#state')).toHaveText(DE.host_open);
    answer();
    await expect(page.locator('#state')).toHaveText(DE.host_closed);
    await expect(button).toHaveText(DE.host_reopen);
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(requests).toBe(1);
  });

  test('an error of the app is not shown as a lost connection', async ({ page }) => {
    const { path } = await open(page);
    await refuseChanges(path);
    const answer = page.waitForResponse('**/host?/close');
    await page.getByRole('button', { name: DE.host_close, exact: true }).click();
    expect((await answer).status()).toBe(500);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(DE.error_title);
    await expect(page.getByText(DE.host_connection)).toHaveCount(0);
  });

  test('says which picture the chat shows, and when saving helps', async ({ page }) => {
    const hints = [DE.share_preview_own, DE.share_preview_ready, DE.share_preview_retry];
    const expectHints = async (...shown: string[]) => {
      for (const hint of hints) {
        await expect(page.getByText(hint)).toHaveCount(shown.includes(hint) ? 1 : 0);
      }
      await expect(page.getByText(DE.share_preview_kept)).toBeVisible();
    };
    // Published past the form, so it has no picture of its own.
    // Its start is one that the form accepts.
    const { path } = await open(page, { startsAt: new Date(Date.now() + 9 * 24 * 60 * 60 * 1000) });
    await expectHints(DE.share_preview_ready, DE.share_preview_retry);
    await page.goto(`${path}/host/edit`);
    await settle(page);
    await page.getByRole('button', { name: DE.edit_save, exact: true }).click();
    await page.waitForURL(/\/host$/);
    await expectHints(DE.share_preview_own);
    // Neither letters that are missing nor an event that has begun change by saving.
    await open(page, { title: 'День рождения' });
    await expectHints(DE.share_preview_ready);
    const { path: begun } = await open(page);
    await start(begun);
    await page.reload();
    await expectHints(DE.share_preview_ready);
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`is accessible and nothing sticks out, ${colorScheme}`, async ({ page }) => {
      test.skip(!hasScripts(), 'the check itself needs scripts');
      await page.emulateMedia({ colorScheme });
      const { path } = await open(page, LONG);
      for (const address of ['', '/print/card', '/print/sheet']) {
        await page.goto(`${path}/host${address}`);
        await settle(page);
        expect(await findOverflow(page), address).toEqual([]);
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(
          violations.map(({ id, nodes }) => `${id}: ${nodes.length}`),
          address
        ).toEqual([]);
      }
    });
  }

  test('still helps after the start', async ({ page }) => {
    const { path } = await open(page);
    await start(path);
    await page.reload();
    await expect(whatsApp(page, DE.share_whatsapp)).toBeVisible();
    expect((await page.goto(`${path}/host/print/card`))?.status()).toBe(200);
  });
});

/** Reads the first QR code out of a picture. */
async function readCode(picture: Buffer) {
  const { data, info } = await sharp(picture)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data), info.width, info.height);
}
/** Millimetres of a length on the screen, where an inch has 96 pixels. */
const mm = (pixels: number) => (pixels * 25.4) / 96;

/** The darkest point in the free space of a code: four modules on every side. White is 255. */
async function darkestAround(page: Page, code: Locator) {
  const box = await code.boundingBox();
  if (!box) throw new Error('Nothing is drawn');
  const modules = Number((await code.getAttribute('viewBox'))?.split(' ')[2]);
  const free = (4 * box.width) / modules;
  const { data, info } = await sharp(
    await page.screenshot({
      clip: {
        ...{ x: box.x - free, y: box.y - free },
        ...{ width: box.width + 2 * free, height: box.height + 2 * free }
      }
    })
  )
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const border = Math.floor((free * info.width) / (box.width + 2 * free)) - 2;
  let darkest = 255;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const isInside =
        x >= border && x < info.width - border && y >= border && y < info.height - border;
      if (!isInside) darkest = Math.min(darkest, data[y * info.width + x] ?? 0);
    }
  }
  return darkest;
}

/** What is on the paper of a PDF, in millimetres: its pages, and the shapes with many corners. */
function readPdf(pdf: Buffer) {
  const inMillimetres = (points: number) => Math.round((points * 254) / 72) / 10;
  const text = pdf.toString('latin1');
  const pages = [...text.matchAll(/\/MediaBox\s*\[([\d. ]+)\]/g)].map(([, box = '']) => {
    const [left = 0, bottom = 0, right = 0, top = 0] = box.trim().split(/\s+/).map(Number);
    return [right - left, top - bottom].map((points) => Math.round(inMillimetres(points)));
  });
  const shapes = [...text.matchAll(/stream\r?\n/g)].flatMap(({ index, 0: { length } }) => {
    const packed = pdf.subarray(index + length, text.indexOf('endstream', index));
    try {
      return shapesOf(inflateSync(packed).toString('latin1'));
    } catch {
      // Other parts, such as fonts, are packed in another way or not at all.
      return [];
    }
  });
  const sizes = shapes.map((size) => size.map(inMillimetres));
  // Dashed lines have many corners as well.
  return { pages, codes: sizes.filter((size) => Math.min(...size) > 1) };
}

/** Follows the commands of a page and returns the size of every filled shape with many corners. */
function shapesOf(commands: string): number[][] {
  type Matrix = [number, number, number, number, number, number];
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  const saved: Matrix[] = [];
  let values: number[] = [];
  let points: [number, number][] = [];
  const found: number[][] = [];
  const add = (x: number, y: number) => {
    const [a, b, c, d, e, f] = matrix;
    points.push([a * x + c * y + e, b * x + d * y + f]);
  };
  for (const word of commands.split(/\s+/)) {
    if (/^[-+.\d]+$/.test(word)) {
      values.push(Number(word));
      continue;
    }
    const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = values;
    if (word === 'q') saved.push(matrix);
    else if (word === 'Q') matrix = saved.pop() ?? matrix;
    else if (word === 'cm') {
      const [A, B, C, D, E, F] = matrix;
      matrix = [
        ...([a * A + b * C, a * B + b * D, c * A + d * C, c * B + d * D] as const),
        ...([e * A + f * C + E, e * B + f * D + F] as const)
      ];
    } else if (word === 'm' || word === 'l') add(a, b);
    else if (word === 're') {
      add(a, b);
      add(a + c, b + d);
    } else if (['f', 'f*', 'n', 'S', 'W', 'W*'].includes(word)) {
      if (word.startsWith('f') && points.length > 400) {
        const sizes = [0, 1].map((axis) => {
          const all = points.map((point) => point[axis] ?? 0);
          return Math.max(...all) - Math.min(...all);
        });
        found.push(sizes);
      }
      points = [];
    }
    values = [];
  }
  return found;
}

test.describe('the printed invitation', () => {
  test.use({ locale: 'de-CH', viewport: { width: 1000, height: 1400 }, deviceScaleFactor: 3 });

  for (const [name, count, paper] of [
    ['card', 1, [105, 148]],
    ['sheet', 4, [210, 297]]
  ] as const) {
    for (const [index, theme] of THEMES.entries()) {
      test(`${name} ${theme}: the code leads to the invitation and has its size`, async ({
        page
      }) => {
        // Every colour of a template, also those with light text on a dark ground.
        const design = { theme, themeVariant: index + 1 };
        const { invitation, path } = await open(page, { ...design, ...LONG });
        await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
        await page.goto(`${path}/host/print/${name}`);
        await settle(page);
        const cards = page.locator('.card');
        await expect(cards).toHaveCount(count);
        for (const card of await cards.all()) {
          const picture = await card.screenshot();
          // Not only the address, also nothing but black on white.
          const grey = await sharp(picture).greyscale().png().toBuffer();
          const code = await readCode(grey);
          expect(code?.data === invitation).toBe(true);
          await expect(card.getByText(invitation, { exact: true })).toBeVisible();

          const [outside, box] = [
            await card.boundingBox(),
            await card.locator('.code').boundingBox()
          ];
          if (!outside || !box) throw new Error('Nothing is drawn');
          expect(mm(box.width)).toBeGreaterThanOrEqual(30);
          expect(mm(box.height)).toBeCloseTo(mm(box.width), 1);
          expect(await darkestAround(page, card.locator('.code'))).toBe(255);
          // Enough for the shortest addresses, too, whose modules are the largest.
          expect(mm(box.x - outside.x)).toBeGreaterThan(8.9);
        }

        // Without backgrounds, as browsers print by default.
        const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: false });
        const { pages, codes } = readPdf(pdf);
        expect(pages).toEqual([paper]);
        // Every card has its code, 32 millimetres wide and high.
        expect(codes).toEqual(Array.from({ length: count }, () => [32, 32]));
      });
    }
  }

  test('contains everything, in the language of the event', async ({ page }) => {
    const { path, invitation } = await open(page, {
      ...{ locale: 'en-GB', title: 'Garden party', hostName: 'Ada', rsvpDate: '2099-06-05' },
      ...{ locationName: 'Garden', address: 'Street 1\n8000 Zürich', description: 'Bring cake' }
    });
    await page.goto(`${path}/host/print/card`);
    const card = page.locator('.card');
    await expect(card).toHaveAttribute('lang', 'en-GB');
    const text = (await card.innerText()).replace(/\s+/g, ' ').trim();
    expect(text).toBe(
      `Garden party Friday, 12 June 2099 18:00 Garden Street 1 8000 Zürich Hosted by Ada ${EN.invitation_deadline.replace('{date}', '5 June')} ${EN.print_scan} ${invitation}`
    );
    // The page around it has the language of the host.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(DE.print_title);
    await expect(page.getByRole('button', { name: DE.print_now })).toHaveCount(
      hasScripts() ? 1 : 0
    );
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByRole('heading', { level: 1 })).toBeHidden();
    await expect(page.locator('footer')).toBeHidden();
    await expect(card).toBeVisible();
  });

  const CONTENTS: Record<string, Partial<NewEvent>> = {
    long: { ...LONG, endsAt: END, rsvpDate: '2099-06-05' },
    'without a place': { title: 'Fest', locationName: null, address: null },
    'the widest letters': {
      ...{ title: 'W'.repeat(120), hostName: 'W'.repeat(80), locationName: 'W'.repeat(80) },
      ...{ address: 'W'.repeat(500), rsvpDate: '2099-06-05', endsAt: END }
    },
    'many lines': { ...LONG, address: Array.from({ length: 250 }, () => 'a').join('\n') },
    emojis: { title: '\u{1F389}'.repeat(120), address: '\u{1F389}'.repeat(500) }
  };
  for (const [name, values] of Object.entries(CONTENTS)) {
    test(`everything fits on the card: ${name}`, async ({ page }) => {
      const { path } = await open(page, values);
      for (const theme of THEMES) {
        await change(path, { theme });
        await page.emulateMedia({ media: 'print' });
        await page.goto(`${path}/host/print/card`);
        await page.evaluate(() => document.fonts.ready);
        const { texts, reply, inside } = await page.locator('.card').evaluate((card) => {
          const of = (selector: string) => card.querySelector(selector)?.getBoundingClientRect();
          const last = card.querySelector('.texts')?.lastElementChild?.getBoundingClientRect();
          return {
            texts: last?.bottom ?? 0,
            reply: of('.code')?.top ?? 0,
            inside:
              (of('.code')?.bottom ?? 0) < card.getBoundingClientRect().bottom &&
              (of('.title')?.top ?? 0) > card.getBoundingClientRect().top
          };
        });
        expect(reply - texts, theme).toBeGreaterThan(0);
        expect(inside, theme).toBe(true);
        expect(await page.locator('.code').count()).toBe(1);
      }
    });
  }

  const everywhere = (letter: string): Partial<NewEvent> => ({
    ...{ title: letter.repeat(120), hostName: letter.repeat(80), locationName: letter.repeat(80) },
    ...{ address: letter.repeat(500), rsvpDate: '2099-06-05', endsAt: END }
  });
  for (const [name, values] of Object.entries({
    Ethiopic: everywhere('\u1220'),
    Chinese: everywhere('\u8b1d'),
    'the widest signs': everywhere('\ufdfd'),
    'marks above and below': {
      ...everywhere('W'),
      address: `W${'\u0323\u0301'.repeat(30)}`.repeat(8)
    },
    'a mark in every line': { ...everywhere('W'), hostName: `W${'\u0323'.repeat(79)}` }
  } satisfies Record<string, Partial<NewEvent>>)) {
    test(`no text ever reaches the code: ${name}`, async ({ page }) => {
      const { path, invitation } = await open(page, values);
      for (const theme of THEMES) {
        await change(path, { theme });
        await page.emulateMedia({ media: 'print' });
        await page.goto(`${path}/host/print/card`);
        await page.evaluate(() => document.fonts.ready);
        expect(await darkestAround(page, page.locator('.code')), theme).toBe(255);
        // What has no room is missing at the end, so the title begins inside of its place.
        const above = await page.locator('.card .texts').evaluate((texts) => {
          const title = texts.querySelector('.title')?.getBoundingClientRect();
          return texts.getBoundingClientRect().top - (title?.top ?? -Infinity);
        });
        expect(above, theme).toBeLessThanOrEqual(0.5);
        const code = await readCode(await page.locator('.card').screenshot());
        expect(code?.data === invitation, theme).toBe(true);
      }
    });
  }

  test('a draft has none, and nobody else sees one', async ({ page, browser }) => {
    const draft = await createEvent({ theme: 'plakat', status: 'draft' });
    await page.goto(draft.hostLink);
    await page.goto(`${draft.invitation}/host/print/card`);
    expect(new URL(page.url()).pathname).toBe(`${draft.invitation}/host/preview`);
    const { path } = await open(page);
    const stranger = await browser.newPage();
    for (const name of ['card', 'sheet']) {
      const answer = await stranger.goto(`${new URL(page.url()).origin}${path}/host/print/${name}`);
      expect(answer?.status()).toBe(404);
    }
    await stranger.close();
  });
});
