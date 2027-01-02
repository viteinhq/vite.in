import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { NewEvent } from '#lib/server/db/events.ts';
import type { ResponseInput } from '#lib/server/db/responses.ts';
import { newToken } from '#lib/server/token.ts';
import { newResponseInput, respondTo } from '../response.ts';
import { change, createEvent, databaseUrl, start } from './event.ts';
import { findOverflow } from './overflow.ts';

// Package 2.3: who is still missing, and how the host reminds them. Every test runs with and without
// JavaScript.

const LONG = 'Donaudampfschifffahrtsgesellschaft';
const START = new Date('2099-06-12T16:00:00Z');
const hasScripts = () => test.info().project.use.javaScriptEnabled !== false;
/** Without this, a test can be faster than the scripts of the page. */
const settle = async (page: Page) => {
  if (hasScripts()) await expect(page.locator('#svelte-announcer')).toHaveCount(1);
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const group = (page: Page, name: string) =>
  page.locator('section').filter({ has: page.locator('h2', { hasText: new RegExp(`^${name}`) }) });
const textOf = async (page: Page, name: string) =>
  new URL((await link(page, name).getAttribute('href')) ?? '').searchParams.get('text');

/** Stores a response as from a guest, and assigns it to the household with somebody of this name. */
async function respond(invitation: string, values: Partial<ResponseInput>, household?: string) {
  const pool = new Pool({ connectionString: databaseUrl() });
  try {
    const publicId = invitation.slice('/e/'.length);
    const input = newResponseInput(values);
    const stored = await respondTo(drizzle({ client: pool }), publicId, newToken(), input);
    if (typeof stored !== 'object') throw new Error(`The response was not stored: ${stored}`);
    if (!household) return;
    await pool.query(
      `update response set household_id = household.id from household
       join invitee on household_id = household.id
       where response.id = $1 and household.event_id = response.event_id and invitee.name = $2`,
      [stored.id, household]
    );
  } finally {
    await pool.end();
  }
}
/** Moves the start, as if the host had done it now. */
async function move(invitation: string) {
  const pool = new Pool({ connectionString: databaseUrl() });
  try {
    await pool.query('update event set rescheduled_at = clock_timestamp() where public_id = $1', [
      invitation.slice('/e/'.length)
    ]);
  } finally {
    await pool.end();
  }
}
/** Adds a list past the preview. */
async function expectPeople(page: Page, invitation: string, text: string) {
  await page.goto(`${invitation}/host/expected/add`);
  await page.locator('textarea[name=list]').fill(text);
  await page.locator('main form[action*="?/preview"] button').first().click();
  await page.locator('main form[action*="?/save"] button').first().click();
  await page.waitForURL(/\/host\/expected$/);
}

const LIST = `Anna Müller + Beat Müller
Tom Weber + Lea Weber + Mia (Kind)
Cem Kaya
Nina Keller + Jan Keller
Lea Roth
Rosa Gast
Ueli Frei`;

/** An event in which somebody is missing for every reason. */
async function gather(page: Page, values: Partial<NewEvent> = {}) {
  const party = await createEvent({
    ...{ title: 'Sommerfest', locale: 'de-CH', startsAt: START, maxCompanions: 3 },
    ...values
  });
  await page.goto(party.hostLink);
  await expectPeople(page, party.invitation, LIST);
  await respond(party.invitation, { guestName: 'Rosa' }, 'Rosa Gast');
  await move(party.invitation);
  await respond(party.invitation, { guestName: 'Anna', companionAdults: 1 }, 'Anna Müller');
  await respond(party.invitation, { guestName: 'Nina', status: 'maybe' }, 'Nina Keller');
  await respond(party.invitation, { guestName: 'cem kaya' });
  await respond(party.invitation, { guestName: 'Lea' });
  await respond(party.invitation, { guestName: 'Onkel Fritz', status: 'maybe' });
  return party;
}
const openPage = async (page: Page, invitation: string) => {
  await page.goto(`${invitation}/host/missing`);
  await settle(page);
};

test.describe('a host', () => {
  test.use({ locale: 'de-CH' });

  test('sees with one click who is missing, and for how many to plan', async ({ page }) => {
    const party = await gather(page);
    await page.goto(`${party.invitation}/host`);
    await link(page, 'Wer fehlt noch?').click();
    await page.waitForURL(/\/host\/missing$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Wer fehlt noch?');
    // Anna and Beat, Cem, and one of the two named Lea.
    await expect(page.locator('.key-figure .main')).toContainText('4');
    await expect(page.locator('.key-figure .main')).toContainText('sind sicher dabei');
    // Then Nina, Fritz and Rosa, who is not confirmed, Ueli, and the three of the Webers.
    await expect(page.locator('.key-figure li')).toHaveText(/^\s*11\s+höchstens\s*$/);

    const names = (name: string) => group(page, name).locator('li :is(label, strong)');
    await expect(names('Offen \\(1\\)')).toHaveText(['Ueli Frei']);
    await expect(names('Vermutlich geantwortet \\(3\\)')).toHaveText([
      ...['Tom Weber, Lea Weber, Mia (Kind)', 'Cem Kaya', 'Lea Roth']
    ]);
    await expect(group(page, 'Vermutlich').getByText('eine von mehreren')).toHaveCount(2);
    await expect(names('Vielleicht \\(2\\)')).toHaveText([
      'Nina Keller, Jan Keller',
      'Onkel Fritz'
    ]);
    await expect(names('Nicht bestätigt \\(1\\)')).toHaveText(['Rosa Gast']);

    // Nobody is reminded who has probably responded. This leads to the place to say so.
    await expect(group(page, 'Vermutlich').locator('[href^="https://wa.me"], input')).toHaveCount(
      0
    );
    await expect(page.locator('input[type=checkbox]')).toHaveCount(3);
    await link(page, 'Zuordnen: cem kaya').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Haushalt zuordnen');
    await button(page, 'Cem Kaya').click();
    await openPage(page, party.invitation);
    await expect(names('Vermutlich geantwortet \\(2\\)')).toHaveCount(2);
  });

  test('reminds one household or the group, and connects to nobody before the click', async ({
    page
  }) => {
    const party = await gather(page, { title: 'Grüezi & hoi #1 \u{1F389} 100 % «schön»' });
    const foreign: { url: string; referer?: string }[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).hostname === 'localhost') return;
      foreign.push({ url: request.url(), referer: request.headers().referer });
    });
    await openPage(page, party.invitation);
    const { origin } = new URL(page.url());
    const invitation = origin + party.invitation;
    const title = 'Grüezi & hoi #1 \u{1F389} 100 % «schön»';
    expect(await textOf(page, 'Per WhatsApp erinnern: Ueli Frei')).toBe(
      `Kleine Erinnerung: ${title}\nFreitag, 12. Juni 2099, 18:00 Uhr\n` +
        `Eine kurze Antwort hilft bei der Planung. Hier geht es zur Einladung:\n${invitation}`
    );
    expect(await textOf(page, 'Per WhatsApp erinnern: Nina Keller, Jan Keller')).toContain(
      'Steht schon fest, ob es klappt?'
    );
    // Without a household, there is a link but nothing to mark.
    expect(await textOf(page, 'Per WhatsApp erinnern: Onkel Fritz')).toContain('ob es klappt?');
    expect(await textOf(page, 'Per WhatsApp erinnern: Rosa Gast')).toContain('Passt es noch?');
    const forAll = await textOf(page, 'Per WhatsApp');
    expect(forAll).toContain(`Kleine Erinnerung an alle: ${title}\n`);
    expect(forAll).not.toMatch(/Anna|Nina|Ueli|Rosa|Fritz|Lea|Kaya/);
    expect(forAll?.endsWith(`\n${invitation}`)).toBe(true);
    // Whatever the page does, it only asks its own server.
    await page.mouse.wheel(0, 5_000);
    await page.waitForLoadState('networkidle');
    expect(foreign).toEqual([]);

    await page.route('https://wa.me/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>WhatsApp</h1>' })
    );
    const reminder = link(page, 'Per WhatsApp erinnern: Ueli Frei');
    await expect(reminder).toHaveAttribute('rel', 'noreferrer');
    await reminder.click();
    await expect(page.getByRole('heading', { name: 'WhatsApp' })).toBeVisible();
    const opened = foreign.filter(({ url }) => url.startsWith('https://wa.me/?text='));
    expect(opened).toHaveLength(1);
    expect(opened[0]?.referer).toBeUndefined();
    // Opening it marks nothing.
    await openPage(page, party.invitation);
    await expect(page.getByText('zuletzt erinnert am')).toHaveCount(0);
  });

  test('marks whom they have reminded, and filters by it', async ({ page }) => {
    const party = await gather(page);
    await openPage(page, party.invitation);
    const open = group(page, 'Offen');
    await button(page, 'Als erinnert markieren').first().click();
    await expect(page.getByRole('alert')).toBeFocused();
    await expect(page.getByRole('alert')).toContainText('Wähl mindestens einen Haushalt aus.');
    await settle(page);
    await open.getByRole('checkbox', { name: 'Ueli Frei' }).check();
    await open.getByRole('button', { name: 'Als erinnert markieren' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'als erinnert markiert' })
    ).toBeFocused();
    await expect(open.getByText(/^zuletzt erinnert am \d+\.\d+\.\d{4}, \d\d:\d\d$/)).toBeVisible();
    // Ready for the next one.
    await expect(open.getByRole('checkbox', { name: 'Ueli Frei' })).not.toBeChecked();

    await settle(page);
    await link(page, 'Noch nicht erinnert (5)').click();
    await page.waitForURL(/\?reminded=no$/);
    await expect(link(page, 'Noch nicht erinnert (5)')).toHaveAttribute('aria-current', 'page');
    await expect(group(page, 'Offen')).toHaveCount(0);
    await expect(page.getByText('Onkel Fritz')).toHaveCount(0);
    await settle(page);
    await page.getByRole('checkbox', { name: 'Rosa Gast' }).check();
    await group(page, 'Nicht bestätigt')
      .getByRole('button', { name: 'Als erinnert markieren' })
      .click();
    // The same part of the list, without the one who is done.
    await expect(link(page, 'Schon erinnert (2)')).toBeVisible();
    await expect(page).toHaveURL(/\?reminded=no$/);
    await expect(group(page, 'Nicht bestätigt')).toHaveCount(0);
    await settle(page);
    await link(page, 'Schon erinnert (2)').click();
    await expect(page.locator('li label')).toHaveText(['Ueli Frei', 'Rosa Gast']);
  });

  test('with scripts, changes a text for all links of its group, and keeps it', async ({
    page,
    context
  }) => {
    test.skip(!hasScripts(), 'without JavaScript, the text is fixed');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const party = await gather(page);
    await openPage(page, party.invitation);
    const token = party.hostLink.slice('/h/'.length);
    const { origin } = new URL(page.url());
    const field = page.getByLabel('Text für offene Haushalte');
    const own = 'Hoi zäme \u{1F44B}\nBitte & danke #2';
    await field.fill(own);
    const expected = `${own}\n${origin}${party.invitation}`;
    expect(await textOf(page, 'Per WhatsApp erinnern: Ueli Frei')).toBe(expected);
    // The others keep theirs.
    expect(await textOf(page, 'Per WhatsApp erinnern: Rosa Gast')).toContain('Passt es noch?');
    await group(page, 'Offen').getByRole('button', { name: 'Text kopieren' }).click();
    await expect(group(page, 'Offen').getByText('Text kopiert.')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(expected);

    // It stays when a household is marked, and when a filter leaves the group out.
    await page.getByRole('checkbox', { name: 'Ueli Frei' }).check();
    await group(page, 'Offen').getByRole('button', { name: 'Als erinnert markieren' }).click();
    await expect(page.getByText('zuletzt erinnert am')).toBeVisible();
    await expect(field).toHaveValue(own);
    await link(page, 'Noch nicht erinnert (5)').click();
    await expect(group(page, 'Offen')).toHaveCount(0);
    await link(page, 'Alle (6)').click();
    await expect(field).toHaveValue(own);

    // With a secret link in it, no row offers WhatsApp.
    for (const secret of [`/h/${token}`, `Hoi ${token}`, `/r/${'x'.repeat(43)}`]) {
      await field.fill(secret);
      await expect(link(page, 'Per WhatsApp erinnern: Ueli Frei')).toHaveCount(0);
      await expect(group(page, 'Offen').getByText('ein geheimer Link')).toBeVisible();
      await expect(group(page, 'Offen').getByRole('button', { name: 'Text kopieren' })).toHaveCount(
        0
      );
    }
    await expect(link(page, 'Per WhatsApp erinnern: Rosa Gast')).toHaveCount(1);
    await field.fill('Hoi');
    await expect(link(page, 'Per WhatsApp erinnern: Ueli Frei')).toHaveCount(1);
    const addresses = await page
      .locator('[href^="https://wa.me"]')
      .evaluateAll((links) => links.map((it) => it.getAttribute('href') ?? ''));
    expect(addresses.some((address) => address.includes(token))).toBe(false);
  });

  test('with scripts, the menu of the device gets the same text', async ({ page }) => {
    test.skip(!hasScripts(), 'needs JavaScript');
    await page.addInitScript(() => {
      const shared: unknown[] = [];
      Object.assign(window, { shared });
      Object.defineProperty(navigator, 'share', {
        value: (data: unknown) => Promise.resolve(shared.push(data))
      });
    });
    const party = await gather(page);
    await openPage(page, party.invitation);
    await group(page, 'Vielleicht').getByRole('button', { name: 'Teilen …' }).click();
    const shared = await page.evaluate(() => (window as unknown as { shared: unknown[] }).shared);
    expect(shared).toEqual([
      { text: await textOf(page, 'Per WhatsApp erinnern: Nina Keller, Jan Keller') }
    ]);
  });

  test('with scripts, nothing is lost when marking gets no answer', async ({ page }) => {
    test.skip(!hasScripts(), 'without JavaScript, the browser says so');
    const party = await gather(page);
    await openPage(page, party.invitation);
    const field = page.getByLabel('Text für offene Haushalte');
    await field.fill('Mein Text');
    await page.getByRole('checkbox', { name: 'Ueli Frei' }).check();
    const lose = (route: Route) =>
      route.request().method() === 'POST' ? route.abort('connectionreset') : route.continue();
    await page.route('**/host/missing*', lose);
    const mark = group(page, 'Offen').getByRole('button', { name: 'Als erinnert markieren' });
    await mark.click();
    await expect(page.getByRole('alert')).toBeFocused();
    await expect(page.getByRole('alert')).toContainText('Die Verbindung ist abgebrochen.');
    await expect(field).toHaveValue('Mein Text');
    await expect(page.getByRole('checkbox', { name: 'Ueli Frei' })).toBeChecked();
    await page.unroute('**/host/missing*', lose);
    await mark.click();
    await expect(page.getByText('zuletzt erinnert am')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('with scripts, a text of the host leads nowhere once there are no reminders', async ({
    page
  }) => {
    test.skip(!hasScripts(), 'without JavaScript, the text is fixed');
    const party = await gather(page);
    const ways = page.locator('[href^="https://wa.me"]');
    const fields = [
      'Text für die Gruppe',
      'Text für offene Haushalte',
      'Text für «Vielleicht»',
      'Text für die Bestätigung'
    ];
    const write = async () => {
      await openPage(page, party.invitation);
      for (const field of fields) await page.getByLabel(field).fill('Mein Text');
      // The group, and one for each row.
      await expect(ways).toHaveCount(1 + 4);
    };

    // Closed meanwhile. Only who has to confirm can still do something.
    await write();
    await change(party.invitation, { responsesClosedAt: new Date() });
    await link(page, 'Noch nicht erinnert (6)').click();
    await expect(page.getByText('neue sind nicht möglich')).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(2);
    await expect(ways).toHaveCount(1 + 1);
    await expect(link(page, 'Per WhatsApp erinnern: Rosa Gast')).toBeVisible();

    // Cancelled meanwhile, and the form is still open.
    await change(party.invitation, { responsesClosedAt: null });
    await write();
    await page.getByRole('checkbox', { name: 'Ueli Frei' }).check();
    await change(party.invitation, { status: 'cancelled' });
    await group(page, 'Offen').getByRole('button', { name: 'Als erinnert markieren' }).click();
    await expect(page.getByRole('alert')).toContainText('Es ist nichts markiert.');
    await expect(page.getByText('Das Event ist abgesagt.')).toBeVisible();
    await expect(page.locator('textarea, main form')).toHaveCount(0);
    await expect(ways).toHaveCount(0);
  });

  test('finds no reminder after the start or a cancellation, also with an open form', async ({
    page
  }) => {
    const party = await gather(page);
    await openPage(page, party.invitation);
    await page.getByRole('checkbox', { name: 'Ueli Frei' }).check();
    await start(party.invitation);
    await group(page, 'Offen').getByRole('button', { name: 'Als erinnert markieren' }).click();
    await expect(page.getByRole('alert')).toBeFocused();
    await expect(page.getByRole('alert')).toContainText('Es ist nichts markiert.');
    await expect(page.getByText('Das Event hat begonnen.')).toBeVisible();
    for (const reason of ['Das Event hat begonnen.', 'Das Event ist abgesagt.']) {
      await openPage(page, party.invitation);
      await expect(page.getByText(reason)).toBeVisible();
      await expect(group(page, 'Offen').getByText('Ueli Frei')).toBeVisible();
      await expect(page.locator('[href^="https://wa.me"], textarea, main form')).toHaveCount(0);
      await change(party.invitation, { status: 'cancelled' });
    }
  });
});

test.describe('the page', () => {
  /** Opens each of its states once, with long texts. */
  async function forEachState(page: Page, check: (name: string) => Promise<void>) {
    const wide = `${LONG.repeat(2)} Muster`;
    const party = await gather(page, { title: `${LONG} ${LONG}` });
    await expectPeople(page, party.invitation, `${wide} + ${LONG} (Kind)\nAnna ${LONG}`);
    await respond(party.invitation, { guestName: wide, status: 'maybe' });
    await respond(party.invitation, { guestName: `Fritz ${LONG}`, status: 'maybe' });
    const open = async (query = '') => {
      await page.goto(`${party.invitation}/host/missing${query}`);
      await settle(page);
    };
    await open();
    await check('all groups');
    await page.locator('main form button').first().click();
    await expect(page.getByRole('alert')).toBeFocused();
    await check('nothing chosen');
    await settle(page);
    await page.locator('input[type=checkbox]').first().check();
    await page.locator('main form button').first().click();
    await expect(page.locator('.notice.success')).toBeFocused();
    await check('marked');
    await open('?reminded=yes');
    await check('filtered');
    if (hasScripts()) {
      await page
        .locator('textarea')
        .last()
        .fill(`/h/${'x'.repeat(43)}`);
      await check('secret link in a text');
    }
    await change(party.invitation, {
      ...{
        rsvpDate: '2020-01-01',
        rsvpDeadline: new Date(0),
        silenceMeans: 'no',
        responsesClosedAt: new Date()
      }
    });
    await open();
    await check('closed after the deadline');
    await change(party.invitation, { status: 'cancelled' });
    await open();
    await check('cancelled');
    const empty = await createEvent();
    await page.goto(empty.hostLink);
    await page.goto(`${empty.invitation}/host/missing`);
    await settle(page);
    await check('without a list');
    await expectPeople(page, empty.invitation, 'Ada');
    await respond(empty.invitation, {}, 'Ada');
    await page.goto(`${empty.invitation}/host/missing`);
    await settle(page);
    await check('everybody has responded');
  }

  for (const locale of ['de-CH', 'en-GB']) {
    test.describe(locale, () => {
      test.use({ locale });

      test('has no known problem', async ({ page }) => {
        test.skip(!hasScripts(), 'axe needs JavaScript');
        test.setTimeout(120_000);
        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
          await forEachState(page, async (name) => {
            const { violations } = await new AxeBuilder({ page })
              .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
              .analyze();
            expect(
              violations.map(({ id, nodes }) => [id, nodes[0]?.html]),
              `${name} ${colorScheme}`
            ).toEqual([]);
          });
        }
      });

      for (const width of [320, 360, 1280]) {
        test(`fits at ${width} pixels, also with large text`, async ({ page }) => {
          test.setTimeout(120_000);
          await page.setViewportSize({ width, height: 740 });
          await forEachState(page, async (name) => {
            for (const size of ['100%', '200%']) {
              expect(await findOverflow(page, size), `${name} at ${size}`).toEqual([]);
            }
            await page.evaluate(() => {
              document.documentElement.style.fontSize = '';
            });
            const small = await page
              .locator('main :is(button, a.standalone, a.button, a.filter, input[type=checkbox])')
              .evaluateAll((controls) =>
                controls
                  .map((control) => ({ box: control.getBoundingClientRect(), control }))
                  .filter(({ box }) => box.width > 0 && (box.width < 44 || box.height < 44))
                  .map(({ box, control }) => `${box.width} x ${box.height} ${control.outerHTML}`)
              );
            expect(small, name).toEqual([]);
          });
        });
      }
    });
  }
});
