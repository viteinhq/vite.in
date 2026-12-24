import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { Pool } from 'pg';
import { createEvent, databaseUrl, responses } from './event.ts';
import { findOverflow } from './overflow.ts';

// Package 1.3: settings, questions, what guests answer, and what both can do afterwards.

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(Date.now() + days * DAY);
const dateIn = (days: number) => inDays(days).toISOString().slice(0, 10);

const query = async (text: string, values: unknown[] = []) => {
  const pool = new Pool({ connectionString: databaseUrl() });
  try {
    return (await pool.query<Record<string, unknown>>(text, values)).rows;
  } finally {
    await pool.end();
  }
};
const idOf = (invitation: string) => invitation.slice('/e/'.length);
const LONG = 'Donaudampfschifffahrtsgesellschaft';
const QUESTIONS = [
  ['Wie reist du an?', 'text', null, false],
  ['Was bringst du mit?', 'choice', ['Kuchen', 'Salat', `Etwas vom Grill für ${LONG}`], true],
  ['Bleibst du über Nacht?', 'yes_no', null, true],
  ['Kommst du schon am Vorabend?', 'yes_no', null, false],
  ['Allergien und Essenswünsche', 'diet', null, false]
] as const;

/** Creates a published event with all types of questions. */
async function createParty(values: Parameters<typeof createEvent>[0] = {}) {
  const event = await createEvent({
    ...{ title: 'Sommerfest', theme: 'plakat', locale: 'de-CH', hostName: 'Lena' },
    ...{ startsAt: inDays(20), maxCompanions: 3, rsvpDate: dateIn(10), silenceMeans: 'no' },
    ...values
  });
  for (const [index, [label, type, options, required]] of QUESTIONS.entries()) {
    await query(
      `insert into question (event_id, label, type, options, required, position)
       select id, $2, $3, $4, $5, $6 from event where public_id = $1`,
      [idOf(event.invitation), label, type, options, required, index + 1]
    );
  }
  return event;
}

const hasScripts = () => test.info().project.use.javaScriptEnabled !== false;
const settle = async (page: Page) => {
  if (hasScripts()) await expect(page.locator('#svelte-announcer')).toHaveCount(1);
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const group = (page: Page, name: string) => page.getByRole('radiogroup', { name });
/** Opens an area that only scripts keep closed. */
const open = async (page: Page, name: string) => {
  const summary = page.locator('summary', { hasText: name });
  if (await summary.isVisible()) await summary.click();
};

const TEXTS = {
  'de-CH': {
    ...{ yes: 'Ja', maybe: 'Vielleicht', no: 'Nein', name: 'Dein Name', adults: 'Erwachsene' },
    ...{ names: 'Namen angeben', adultNames: 'Namen der Erwachsenen', note: 'Notiz (freiwillig)' },
    ...{ send: 'Antwort senden', change: 'Antwort ändern', missing: 'Beantworte diese Frage.' },
    ...{ about: 'Bei «Nein» zählen nur Name und Notiz.', diet: 'Allergien und Essenswünsche' },
    ...{ free: 'Freiwillig. Nur der Gastgeber sieht deine Antwort.', optional: '(freiwillig)' },
    only: 'Diese Antwort ist nicht mehr möglich. Du kannst nur noch «Nein» wählen.',
    maybeAlone:
      'Diese Antwort ist nicht mehr möglich, und du kannst niemanden mehr mitbringen. Wähle «Vielleicht» ohne Begleitung oder «Nein».',
    yesAlone:
      'Diese Antwort ist nicht mehr möglich, und du kannst niemanden mehr mitbringen. Wähle «Ja» ohne Begleitung oder «Nein».'
  },
  'en-GB': {
    ...{ yes: 'Yes', maybe: 'Maybe', no: 'No', name: 'Your name', adults: 'Adults' },
    ...{ names: 'Add names', adultNames: 'Names of the adults', note: 'Note (optional)' },
    ...{ send: 'Send response', change: 'Change response', missing: 'Answer this question.' },
    ...{ about: 'With “No”, only your name and note count.', diet: 'Allergies and dietary wishes' },
    ...{ free: 'Optional. Only the host sees your answer.', optional: '(optional)' },
    only: 'This answer is no longer possible. You can only choose “No” now.',
    maybeAlone:
      'This answer is no longer possible, and you can no longer bring anybody. Choose “Maybe” without companions or “No”.',
    yesAlone:
      'This answer is no longer possible, and you can no longer bring anybody. Choose “Yes” without companions or “No”.'
  }
} as const;

for (const locale of ['de-CH', 'en-GB'] as const) {
  test.describe(`a guest in ${locale}`, () => {
    test.use({ locale });
    const t = TEXTS[locale];
    const status = (page: Page) => page.locator('.status');
    const [travel, food, night, eve] = QUESTIONS.map(([label]) => label);

    test('says yes, and answers every type of question', async ({ page }) => {
      const { invitation } = await createParty({ locale });
      await page.goto(invitation);
      await settle(page);
      await status(page).getByLabel(t.yes, { exact: true }).check();
      await page.getByLabel(t.name).fill('Mia Beispiel');
      await page.getByRole('spinbutton', { name: t.adults }).fill('2');
      await open(page, t.names);
      await page.getByLabel(t.adultNames).fill('Noah');
      await page.getByLabel(`${travel} ${t.optional}`).fill('Mit dem Zug');
      await expect(page.getByLabel(t.diet)).toHaveAccessibleDescription(t.free);
      await page.getByLabel(t.diet).fill('Keine Nüsse');
      await button(page, t.send).click();

      // Two required answers are missing. The first one gets the focus, and nothing is lost.
      for (const label of [food, night]) {
        await expect(group(page, label ?? '')).toHaveAccessibleDescription(new RegExp(t.missing));
      }
      await expect(
        group(page, food ?? '')
          .getByRole('radio')
          .first()
      ).toBeFocused();
      await expect(page.locator('[autofocus]')).toHaveCount(1);
      await expect(page.getByLabel(t.name)).toHaveValue('Mia Beispiel');
      await expect(page.getByLabel(t.adultNames)).toHaveValue('Noah');
      await expect(page.getByLabel(t.diet)).toHaveValue('Keine Nüsse');
      await group(page, food ?? '')
        .getByLabel('Salat')
        .check();
      await group(page, night ?? '')
        .getByLabel(t.no, { exact: true })
        .check();
      await button(page, t.send).click();
      await expect(page).toHaveURL(/\/reply$/);
      const row = responses(page);
      for (const text of [
        ...['Mia Beispiel', 'Noah', travel, 'Mit dem Zug', food, 'Salat', night, t.no, t.diet],
        'Keine Nüsse'
      ]) {
        await expect(row).toContainText(text ?? '');
      }
      await expect(row).not.toContainText(eve ?? '');

      // The form for changes contains the same.
      await expect(group(page, food ?? '').getByLabel('Salat')).toBeChecked();
      await expect(group(page, night ?? '').getByLabel(t.no, { exact: true })).toBeChecked();
      await expect(page.getByLabel(t.adultNames)).toHaveValue('Noah');
      await status(page).getByLabel(t.no, { exact: true }).check();
      await button(page, t.change).click();
      await expect(row).toContainText(t.no);
      for (const text of ['Noah', 'Mit dem Zug', 'Salat', 'Keine Nüsse']) {
        await expect(row).not.toContainText(text);
      }
      expect(
        await query(
          `select count(answer.*)::int + count(companion.*)::int as rows from event
           join response on event_id = event.id
           left join answer on answer.response_id = response.id
           left join companion on companion.response_id = response.id
           where public_id = $1`,
          [idOf(invitation)]
        )
      ).toEqual([{ rows: 0 }]);
    });

    test('says maybe without any answer', async ({ page }) => {
      const { invitation } = await createParty({ locale });
      await page.goto(invitation);
      await status(page).getByLabel(t.maybe, { exact: true }).check();
      await page.getByLabel(t.name).fill('Mia Beispiel');
      await button(page, t.send).click();
      await expect(responses(page)).toContainText(t.maybe);
    });

    test('says maybe, and answers every type of question', async ({ page }) => {
      const { invitation } = await createParty({ locale });
      await page.goto(invitation);
      await settle(page);
      await status(page).getByLabel(t.maybe, { exact: true }).check();
      await page.getByLabel(t.name).fill('Mia Beispiel');
      await page.getByLabel(`${travel} ${t.optional}`).fill('Mit dem Zug');
      await group(page, food ?? '')
        .getByLabel('Salat')
        .check();
      await group(page, night ?? '')
        .getByLabel(t.yes, { exact: true })
        .check();
      await page.getByLabel(t.diet).fill('Keine Nüsse');
      await button(page, t.send).click();
      await expect(page).toHaveURL(/\/reply$/);
      for (const text of [t.maybe, 'Mit dem Zug', 'Salat', night, t.yes, 'Keine Nüsse']) {
        await expect(responses(page)).toContainText(text ?? '');
      }
    });

    // The host changes the event while the form is open. The one message names only what is left.
    for (const [before, now, message, left] of [
      [t.no, 'responses_closed_at = now()', t.only, [t.no]],
      [t.maybe, 'responses_closed_at = now()', t.maybeAlone, [t.maybe, t.no]],
      [undefined, 'allow_maybe = false, max_companions = 0', t.yesAlone, [t.yes, t.no]]
    ] as const) {
      test(`reads which answers are left: ${left.join(', ')}`, async ({ page }) => {
        const { invitation } = await createEvent({ locale, maxCompanions: 3 });
        await page.goto(invitation);
        if (before) {
          await status(page).getByLabel(before, { exact: true }).check();
          await page.getByLabel(t.name).fill('Mia');
          await button(page, t.send).click();
          await expect(page).toHaveURL(/\/reply$/);
        }
        await settle(page);
        await status(page)
          .getByLabel(before ? t.yes : t.maybe, { exact: true })
          .check();
        await page.getByLabel(t.name).fill('Mia');
        await page.getByRole('spinbutton', { name: t.adults }).fill('2');
        await query(`update event set ${now} where public_id = $1`, [idOf(invitation)]);
        await button(page, before ? t.change : t.send).click();

        const radios = status(page).getByRole('radio');
        await expect(radios).toHaveCount(left.length);
        await expect(status(page).getByRole('radiogroup')).toHaveAccessibleDescription(
          new RegExp(message.replaceAll('.', '\\.'))
        );
        await expect(radios.first()).toBeFocused();
        await expect(page.locator('[autofocus]')).toHaveCount(1);
        await expect(page.getByRole('alert')).toHaveCount(0);
        // Whoever follows the advice is done.
        await status(page).getByLabel(left[0], { exact: true }).check();
        await button(page, before ? t.change : t.send).click();
        await expect(page).toHaveURL(/\/reply$/);
        await expect(responses(page)).toContainText(left[0]);
      });
    }

    test('says no with name and note', async ({ page }) => {
      const { invitation } = await createParty({ locale });
      await page.goto(invitation);
      await status(page).getByLabel(t.no, { exact: true }).check();
      const others = page.locator('.coming');
      if (hasScripts()) {
        await expect(others).toBeHidden();
        await expect(page.getByText(t.about)).toBeHidden();
      } else {
        // Everything is there, and the page says that it does not matter.
        await expect(others).toBeVisible();
        await expect(page.getByText(t.about)).toBeVisible();
        await page.getByRole('spinbutton', { name: t.adults }).fill('2');
        await page.getByLabel(t.diet).fill('Keine Nüsse');
      }
      await page.getByLabel(t.name).fill('Mia Beispiel');
      await page.getByLabel(t.note).fill('Schade');
      await button(page, t.send).click();
      await expect(responses(page)).toContainText('Schade');
      await expect(responses(page)).not.toContainText('Keine Nüsse');
    });
  });
}

test.describe('in German', () => {
  test.use({ locale: 'de-CH' });

  test('only what matters is visible with scripts, before and after they arrive', async ({
    page
  }) => {
    test.skip(!hasScripts());
    const { invitation } = await createParty();
    let release = () => {};
    const begun = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\.js$/, async (route) => {
      await begun;
      await route.continue();
    });
    await page.goto(invitation, { waitUntil: 'commit' });
    const others = page.locator('.coming');
    const choose = (name: string) => page.locator('.status').getByLabel(name, { exact: true });
    await expect(choose('Ja')).toBeVisible();
    for (const round of ['before', 'after']) {
      if (round === 'before') await expect(others).toBeHidden();
      for (const [name, visible] of [
        ['Ja', true],
        ['Nein', false],
        ['Vielleicht', true]
      ] as const) {
        await choose(name).check();
        await expect(others).toBeVisible({ visible });
      }
      release();
      await settle(page);
      await expect(choose('Vielleicht')).toBeChecked();
    }
    // A question about something else never decides what is visible.
    await group(page, 'Bleibst du über Nacht?').getByLabel('Ja', { exact: true }).check();
    await choose('Nein').check();
    await expect(others).toBeHidden();
    // A number that makes no sense cannot keep anybody from declining.
    await choose('Ja').check();
    await page.getByRole('spinbutton', { name: 'Erwachsene' }).fill('99');
    await choose('Nein').check();
    await page.getByLabel('Dein Name').fill('Mia');
    await button(page, 'Antwort senden').click();
    await expect(page).toHaveURL(/\/reply$/);
  });

  test('a problem with names opens their area and gets the focus', async ({ page }) => {
    const { invitation } = await createParty();
    await page.goto(invitation);
    await settle(page);
    await page.locator('.status').getByLabel('Vielleicht').check();
    await page.getByLabel('Dein Name').fill('Mia');
    await open(page, 'Namen angeben');
    await page.getByLabel('Namen der Kinder').fill('Noah\nLea');
    await button(page, 'Antwort senden').click();
    const names = page.getByLabel('Namen der Kinder');
    await expect(names).toBeFocused();
    await expect(names).toHaveValue('Noah\nLea');
    await expect(names).toHaveAccessibleDescription(/mehr Namen als Personen/);
  });

  /** The message that explains why a form came back. It is visible, has the focus and is announced. */
  const expectNotice = async (page: Page, text: string) => {
    const notice = page.getByRole('alert');
    await expect(notice).toContainText(text);
    await expect(notice).toBeFocused();
    await expect(notice).toBeInViewport({ ratio: 1 });
    await expect(page.locator('[autofocus]')).toHaveCount(1);
  };
  const LEFT_OUT = 'Du kannst niemanden mehr mitbringen. Deine Begleitung ist nicht gespeichert.';
  const stored = (invitation: string) =>
    query(
      `select guest_name, note, count(companion.*)::int as companions from event
       join response on event_id = event.id left join companion on response_id = response.id
       where public_id = $1 group by response.id`,
      [idOf(invitation)]
    );

  test('says that nobody can come along any more, and keeps the rest', async ({ page }) => {
    const { invitation } = await createParty();
    await page.goto(invitation);
    await settle(page);
    await page.locator('.status').getByLabel('Ja', { exact: true }).check();
    await page.getByLabel('Dein Name').fill('Mia');
    await page.getByRole('spinbutton', { name: 'Erwachsene' }).fill('2');
    await group(page, 'Was bringst du mit?').getByLabel('Salat').check();
    await page.getByLabel('Notiz').fill('Bis bald');
    await query('update event set max_companions = 0 where public_id = $1', [idOf(invitation)]);

    // Also when another problem comes first.
    await button(page, 'Antwort senden').click();
    await expectNotice(page, LEFT_OUT);
    await expect(group(page, 'Bleibst du')).toHaveAccessibleDescription(/Beantworte diese Frage/);
    expect(await stored(invitation)).toEqual([]);

    await expect(page.getByLabel('Dein Name')).toHaveValue('Mia');
    await expect(page.getByLabel('Notiz')).toHaveValue('Bis bald');
    await expect(group(page, 'Was bringst du mit?').getByLabel('Salat')).toBeChecked();
    await group(page, 'Bleibst du').getByLabel('Ja', { exact: true }).check();
    await button(page, 'Antwort senden').click();
    await expect(page).toHaveURL(/\/reply$/);
    expect(await stored(invitation)).toEqual([
      { guest_name: 'Mia', note: 'Bis bald', companions: 0 }
    ]);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('says so when the limit alone is the reason', async ({ page }) => {
    const { invitation } = await createEvent({ locale: 'de-CH', maxCompanions: 3 });
    await page.goto(invitation);
    await settle(page);
    await page.locator('.status').getByLabel('Vielleicht').check();
    await page.getByLabel('Dein Name').fill('Mia');
    await page.getByRole('spinbutton', { name: 'Kinder' }).fill('1');
    await query('update event set max_companions = 0 where public_id = $1', [idOf(invitation)]);
    await button(page, 'Antwort senden').click();
    await expectNotice(page, LEFT_OUT);
    await expect(page.locator('.status').getByLabel('Vielleicht')).toBeChecked();
    expect(await stored(invitation)).toEqual([]);
  });

  test('says that nobody can come along once responses are closed', async ({ page }) => {
    const { invitation } = await createEvent({ locale: 'de-CH', maxCompanions: 3 });
    await page.goto(invitation);
    await page.locator('.status').getByLabel('Ja', { exact: true }).check();
    await page.getByLabel('Dein Name').fill('Mia');
    await button(page, 'Antwort senden').click();
    await expect(page).toHaveURL(/\/reply$/);
    await settle(page);
    await page.getByRole('spinbutton', { name: 'Erwachsene' }).fill('1');
    await open(page, 'Namen angeben');
    await page.getByLabel('Namen der Erwachsenen').fill('Noah');
    await page.getByLabel('Notiz').fill('Zu zweit');
    await query('update event set responses_closed_at = now() where public_id = $1', [
      idOf(invitation)
    ]);
    await button(page, 'Antwort ändern').click();
    await expectNotice(page, LEFT_OUT);
    await expect(page.getByText('nimmt zurzeit keine neuen Zusagen an')).toBeVisible();
    await expect(page.getByLabel('Notiz')).toHaveValue('Zu zweit');
    expect(await stored(invitation)).toEqual([{ guest_name: 'Mia', note: null, companions: 0 }]);
    await button(page, 'Antwort ändern').click();
    await expect(responses(page)).toContainText('Zu zweit');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('a form that was refused as a whole explains it with the focus', async ({ page }) => {
    const change = (invitation: string, change: string) =>
      query(`update event set ${change} where public_id = $1`, [idOf(invitation)]);
    const focused = page.locator('.notice:focus');
    for (const [text, happens] of [
      ['Antworten sind nicht mehr möglich.', "starts_at = now() - interval '1 minute'"],
      ['nimmt zurzeit keine neuen Antworten an', 'responses_closed_at = now()']
    ] as const) {
      const { invitation } = await createEvent({ locale: 'de-CH' });
      await page.goto(invitation);
      await settle(page);
      await page.locator('.status').getByLabel('Ja', { exact: true }).check();
      await page.getByLabel('Dein Name').fill('Mia');
      await change(invitation, happens);
      await button(page, 'Antwort senden').click();
      await expect(focused).toContainText(text);
    }
  });

  test('an answer without a duty has room beside its texts', async ({ page }) => {
    const { invitation } = await createParty({ theme: 'briefkarte' });
    for (const width of [320, 360, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(invitation);
      await page.evaluate(() => document.fonts.ready);
      await page.locator('.status').getByLabel('Ja', { exact: true }).check();
      const rooms = await group(page, 'Vorabend')
        .locator('.face')
        .evaluateAll((faces) =>
          faces.map((face) => {
            const range = document.createRange();
            range.selectNodeContents(face);
            const [outer, inner] = [face.getBoundingClientRect(), range.getBoundingClientRect()];
            return Math.min(inner.left - outer.left, outer.right - inner.right);
          })
        );
      expect(rooms).toHaveLength(3);
      expect(Math.min(...rooms), `at ${width} pixels`).toBeGreaterThanOrEqual(6);
    }
  });

  test('the invitation says until when, what silence means, and for whom it is', async ({
    page
  }) => {
    const { invitation, hostLink } = await createEvent({
      ...{ locale: 'de-CH', startsAt: new Date('2027-06-12T16:00:00Z'), maxCompanions: 0 },
      ...{ rsvpDate: '2027-06-05', silenceMeans: 'no' }
    });
    await page.goto(invitation);
    const article = page.locator('article');
    await expect(article).toContainText(
      'Bitte antworte bis 5. Juni. Ohne Antwort rechnen wir nicht mit dir. Die Einladung gilt für dich allein.'
    );
    await page.goto(hostLink);
    await expect(page.locator('main')).toContainText(
      /Antwortfrist: 5\. Juni\.\s+Wer nicht antwortet, gilt als abgesagt\./
    );
    await query("update event set rsvp_deadline = now() - interval '1 hour' where public_id = $1", [
      idOf(invitation)
    ]);
    await page.goto(invitation);
    await expect(article).toContainText(
      'Die Antwortfrist war am 5. Juni. Du kannst trotzdem noch antworten.'
    );
    await expect(article).not.toContainText('rechnen wir nicht');
    await page.getByLabel('Ja', { exact: true }).check();
    await page.getByLabel('Dein Name').fill('Mia');
    await button(page, 'Antwort senden').click();
    await page.goto(hostLink);
    await expect(responses(page)).toContainText('Ja (nach der Frist)');
  });

  test('a host decides about companions without opening anything', async ({ page }) => {
    // A short title: a longer one would scroll inside of its field, which is no overflow.
    const { hostLink } = await createEvent({ locale: 'de-CH', title: 'Fest', maxCompanions: 2 });
    const field = page.getByRole('spinbutton', { name: 'Begleitpersonen pro Antwort' });
    const ALONE = 'Die Einladung gilt für dich allein.';
    await page.goto(hostLink);
    for (const [address, value] of [
      [page.url().replace(/\/host$/, '/host/edit'), '2'],
      ['/new', '0']
    ] as const) {
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 740 });
        await page.goto(address);
        await settle(page);
        await expect(field).toBeVisible();
        await expect(field).toHaveValue(value);
        await expect(field).toHaveAccessibleDescription(new RegExp(`Bei 0 .*${ALONE}`));
        // Directly between the description and the other settings.
        const places = await page
          .locator('[name=description], [name=max_companions], [name=allow_maybe][type=checkbox]')
          .evaluateAll((fields) => fields.map((field) => field.getAttribute('name')));
        expect(places).toEqual(['description', 'max_companions', 'allow_maybe']);
        for (const size of ['100%', '200%']) expect(await findOverflow(page, size)).toEqual([]);
      }
    }
    await expect(page.locator('summary', { hasText: 'Mehr Einstellungen' })).not.toContainText(
      'Begleitung'
    );
    if (hasScripts()) {
      const live = page.locator('.live');
      await expect(live).toContainText(ALONE);
      await field.fill('1');
      await expect(live).not.toContainText(ALONE);
    }
    await page.locator('[name=title]').fill('Sommerfest');
    await page.locator('[name=host_name]').fill('Lena');
    await page.locator('[name=start_date]').fill(dateIn(20));
    await page.locator('[name=start_time]').fill('18:00');
    await field.fill('11');
    // The browser would already stop this number.
    await page.locator('form:has([name=title])').evaluate((form) => {
      (form as HTMLFormElement).noValidate = true;
    });
    await button(page, 'Vorschau ansehen').click();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('11');
    await expect(field).toHaveAccessibleDescription(/Gib eine Zahl von 0 bis 10 an/);
    // Its problem opens nothing else.
    if (hasScripts()) await expect(page.locator('[name=rsvp_date]')).toBeHidden();
  });

  test('a host sets deadline, silence and maybe, and sees the sentence at once', async ({
    page
  }) => {
    await page.goto('/new');
    await settle(page);
    const field = (name: string) => page.locator(`[name=${name}]:not([type=hidden])`);
    await field('title').fill('Sommerfest');
    await field('host_name').fill('Lena');
    await field('start_date').fill('2027-06-12');
    await field('start_time').fill('18:00');
    await field('max_companions').fill('2');
    await open(page, 'Mehr Einstellungen');
    await expect(field('allow_maybe')).toBeChecked();
    await field('allow_maybe').uncheck();
    await field('silence_means').selectOption('no');
    await button(page, 'Vorschau ansehen').click();
    // Silence needs a deadline.
    await expect(field('silence_means')).toBeFocused();
    await expect(field('silence_means')).toHaveAccessibleDescription(/Gib eine Antwortfrist an/);
    await expect(field('allow_maybe')).not.toBeChecked();
    await field('rsvp_date').fill('2027-06-13');
    await button(page, 'Vorschau ansehen').click();
    await expect(field('rsvp_date')).toBeFocused();
    await expect(field('rsvp_date')).toHaveAccessibleDescription(/nicht nach dem Tag des Beginns/);
    await field('rsvp_date').fill('2027-06-05');
    const sentence = 'Bitte antworte bis 5. Juni. Ohne Antwort rechnen wir nicht mit dir.';
    if (hasScripts()) await expect(page.locator('.live')).toContainText(sentence);
    await button(page, 'Vorschau ansehen').click();
    await expect(page).toHaveURL(/\/host\/preview$/);
    await expect(page.locator('article')).toContainText(sentence);
    await page.getByRole('link', { name: 'Bearbeiten' }).click();
    await expect(field('rsvp_date')).toHaveValue('2027-06-05');
    await expect(field('silence_means')).toHaveValue('no');
    await expect(field('allow_maybe')).not.toBeChecked();
    await page.goBack();
    await button(page, 'Veröffentlichen').click();
    await page.goto(page.url().replace(/\/host$/, ''));
    await expect(page.locator('.status').getByRole('radio')).toHaveCount(2);
    await expect(page.getByLabel('Vielleicht')).toHaveCount(0);
  });

  test('a host adds, changes, moves and deletes questions', async ({ page }) => {
    const { invitation, hostLink } = await createEvent({ status: 'draft', locale: 'de-CH' });
    await page.goto(hostLink);
    await page.getByRole('link', { name: 'Fragen an deine Gäste' }).click();
    await expect(page.getByText('Noch keine Fragen.')).toBeVisible();
    const rows = page.getByRole('listitem');
    const type = page.getByLabel('Art der Frage');
    const label = page.getByLabel('Frage', { exact: true });
    const options = page.getByLabel('Möglichkeiten zur Auswahl');
    const required = page.getByLabel('Wer zusagt, muss antworten');
    const save = () => button(page, 'Frage speichern').click();

    await expect(label).toHaveAccessibleDescription(/nicht nach Gesundheit oder Allergien/);
    await expect(options).toBeHidden();
    await save();
    await expect(label).toBeFocused();
    await expect(label).toHaveAccessibleDescription(/Gib eine Frage an/);
    await label.fill('Wie reist du an?');
    await save();
    await expect(rows).toHaveCount(1);

    await type.selectOption('choice');
    await expect(options).toBeVisible();
    await label.fill('Was bringst du mit?');
    await options.fill('Kuchen');
    await required.check();
    await save();
    await expect(options).toBeFocused();
    await expect(options).toHaveAccessibleDescription(/mindestens 2 Möglichkeiten/);
    await expect(required).toBeChecked();
    await options.fill('Kuchen\nSalat');
    await save();
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText('Auswahl, Pflicht bei Ja');

    // The prepared question has nothing to fill in, and exists once.
    await type.selectOption('diet');
    for (const field of [label, options, required]) await expect(field).toBeHidden();
    await expect(page.getByText('immer freiwillig')).toBeVisible();
    await save();
    await expect(rows.nth(2)).toContainText('Allergien und Essenswünsche');
    await expect(type.locator('option')).toHaveCount(3);

    await button(page, 'Nach oben: Was bringst du mit?').click();
    await expect(rows.first()).toContainText('Was bringst du mit?');
    await page.getByRole('link', { name: 'Ändern: Wie reist du an?' }).click();
    await expect(label).toHaveValue('Wie reist du an?');
    await label.fill('Kommst du mit dem Zug?');
    await type.selectOption('yes_no');
    await save();
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(1)).toContainText('Kommst du mit dem Zug?');

    await page.getByRole('link', { name: 'Zur Vorschau' }).click();
    await button(page, 'Veröffentlichen').click();
    const questions = `${invitation}/host/questions`;
    await page.goto(questions);
    const late = await page.context().newPage();
    await late.goto(questions);
    await late.getByRole('link', { name: 'Ändern: Kommst du mit dem Zug?' }).click();
    await late.getByLabel('Frage', { exact: true }).fill('Kommst du mit dem Bus?');

    await page.goto(invitation);
    await page.locator('.status').getByLabel('Ja', { exact: true }).check();
    await page.getByLabel('Dein Name').fill('Mia');
    await group(page, 'Was bringst du mit?').getByLabel('Salat').check();
    await button(page, 'Antwort senden').click();
    await expect(page).toHaveURL(/\/reply$/);

    // A form that was opened before comes back with everything, and can become another question.
    await button(late, 'Frage speichern').click();
    await expect(late.getByRole('alert')).toBeFocused();
    await expect(late.getByRole('alert')).toContainText('Inzwischen hat jemand geantwortet');
    await expect(late.getByLabel('Frage', { exact: true })).toHaveValue('Kommst du mit dem Bus?');
    await button(late, 'Frage speichern').click();
    await expect(late.getByRole('listitem')).toHaveCount(4);
    await late.close();

    await page.goto(questions);
    await expect(page.getByRole('link', { name: /^Ändern/ })).toHaveCount(0);
    await expect(page.getByText('Es gibt schon Antworten.')).toBeVisible();
    await page.getByRole('link', { name: 'Löschen: Was bringst du mit?' }).click();
    await expect(page.getByText('1 Antwort auf diese Frage wird mitgelöscht')).toBeVisible();
    await button(page, 'Frage löschen').click();
    await expect(rows).toHaveCount(3);
    await expect(page.locator('main')).not.toContainText('Was bringst du mit?');
  });

  test('a host closes the responses and opens them again', async ({ page }) => {
    const { invitation, hostLink } = await createParty();
    await page.goto(invitation);
    await page.locator('.status').getByLabel('Vielleicht').check();
    await page.getByLabel('Dein Name').fill('Mia');
    await button(page, 'Antwort senden').click();
    await expect(page).toHaveURL(/\/reply$/);

    await page.goto(hostLink);
    await expect(page.getByText('Antworten sind offen.')).toBeVisible();
    await button(page, 'Antworten schliessen').click();
    await expect(page.getByText('Antworten sind geschlossen.')).toBeVisible();
    await page.goto(invitation);
    await expect(page.getByText('nimmt zurzeit keine neuen Antworten an')).toBeVisible();
    await expect(page.locator('article form')).toHaveCount(0);
    await page.goto(`${invitation}/reply`);
    await expect(page.getByText('nimmt zurzeit keine neuen Zusagen an')).toBeVisible();
    await expect(page.locator('.status').getByRole('radio')).toHaveCount(2);
    await page.locator('.status').getByLabel('Nein').check();
    await expect(
      page.getByText('Begleitung und Antworten auf Fragen werden gelöscht')
    ).toBeVisible();
    await button(page, 'Antwort ändern').click();
    await expect(responses(page)).toContainText('Nein');

    await page.goto(hostLink);
    await button(page, 'Antworten wieder öffnen').click();
    await expect(page.getByText('Antworten sind offen.')).toBeVisible();
    await page.goto(invitation);
    await expect(button(page, 'Antwort senden')).toBeVisible();
  });

  test('a host sees and hears the new state after closing and opening responses', async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    const { invitation, hostLink } = await createParty();
    const state = page.locator('#state');
    const isShown = async (text: string) => {
      await expect(page).toHaveURL(`${invitation}/host#state`);
      await expect(state).toHaveText(text);
      await expect(state).toBeFocused();
      await expect(state).toBeInViewport({ ratio: 1 });
    };
    await page.goto(hostLink);
    await expect(state).not.toBeFocused();
    await button(page, 'Antworten schliessen').click();
    await isShown('Antworten sind geschlossen. Gäste können nur noch absagen.');
    await expect(button(page, 'Antworten wieder öffnen')).toBeInViewport({ ratio: 1 });

    // Loading the page again only reads. It shows what is stored by then.
    await query('update event set responses_closed_at = null where public_id = $1', [
      idOf(invitation)
    ]);
    await page.reload();
    await expect(state).toHaveText('Antworten sind offen.');
    expect(
      await query('select responses_closed_at from event where public_id = $1', [idOf(invitation)])
    ).toEqual([{ responses_closed_at: null }]);

    await button(page, 'Antworten schliessen').click();
    await isShown('Antworten sind geschlossen. Gäste können nur noch absagen.');
    await button(page, 'Antworten wieder öffnen').click();
    await isShown('Antworten sind offen.');

    // The address alone says nothing about the state.
    await page.goto('about:blank');
    await page.goto(`${invitation}/host#state`);
    await isShown('Antworten sind offen.');
  });

  test('a guest deletes the own response', async ({ page }) => {
    const { invitation } = await createParty();
    await page.goto(invitation);
    const offer = page.getByText('Du hast schon geantwortet.');
    await expect(offer).toHaveCount(0);
    await page.locator('.status').getByLabel('Nein').check();
    await page.getByLabel('Dein Name').fill('Mia Beispiel');
    await button(page, 'Antwort senden').click();
    const link = (await page.locator('section a').textContent()) ?? '';
    await page.goto(invitation);
    await expect(offer).toBeVisible();
    await page.getByRole('link', { name: 'Antwort ansehen' }).click();
    await expect(responses(page)).toContainText('Mia Beispiel');
    await page.getByRole('link', { name: 'Antwort löschen' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Antwort löschen?');
    await page.getByRole('link', { name: 'Abbrechen' }).click();
    await expect(responses(page)).toContainText('Mia Beispiel');
    await page.goto(`${invitation}/reply/delete`);
    await button(page, 'Antwort löschen').click();
    await expect(page).toHaveURL(/\/reply\/deleted$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Antwort gelöscht');
    await expect(page.locator('main')).not.toContainText('Mia');
    await page.getByRole('link', { name: 'Zur Einladung' }).click();
    await expect(button(page, 'Antwort senden')).toBeVisible();
    await expect(offer).toHaveCount(0);
    expect((await page.goto(link))?.status()).toBe(404);
  });
});

test.describe('every new page', () => {
  test.use({ locale: 'de-CH' });

  /** Opens each page and each of its states once, with long texts. */
  async function forEachPage(
    page: Page,
    theme: string,
    themeVariant: number,
    check: (name: string) => Promise<void>
  ) {
    const { invitation, hostLink } = await createParty({
      ...{ theme, themeVariant, title: `Fest der ${LONG}` }
    });
    const answer = async (name: string) => {
      await page.locator('.status').getByLabel('Ja', { exact: true }).check();
      await page.getByLabel('Dein Name').fill(name);
      await page.getByRole('spinbutton', { name: 'Erwachsene' }).fill('2');
      await open(page, 'Namen angeben');
    };
    await page.goto(invitation);
    await settle(page);
    await check('invitation');
    await answer('Mia');
    await check('invitation with yes');
    await page.getByLabel('Namen der Erwachsenen').fill('Noah\nLea\nTim');
    await button(page, 'Antwort senden').click();
    await expect(page.locator('[aria-invalid=true]').first()).toBeVisible();
    await check('invitation with problems');
    await page.getByLabel('Namen der Erwachsenen').fill(`Noah\n${LONG}`);
    await page.getByLabel('Wie reist du an?').fill(LONG.repeat(3));
    await group(page, 'Was bringst du mit?').getByLabel('Etwas vom Grill').check();
    await group(page, 'Bleibst du').getByLabel('Ja', { exact: true }).check();
    await button(page, 'Antwort senden').click();
    await expect(page).toHaveURL(/\/reply$/);
    await settle(page);
    await check('reply');
    await page.locator('.status').getByLabel('Nein', { exact: true }).check();
    await check('reply with no');
    await page.goto(invitation);
    await check('invitation after a response');
    await page.goto(`${invitation}/reply/delete`);
    await check('delete the response');
    await page.goto(`${invitation}/reply/deleted`);
    await check('deleted response');
    if (themeVariant > 1) return;

    await page.goto(hostLink);
    await check('host');
    await page.goto(`${invitation}/host/questions`);
    await check('questions with responses');
    await page.getByRole('link', { name: 'Löschen: Bleibst du' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Frage löschen?');
    await check('delete a question');
    await button(page, 'Frage löschen').click();
    await page.getByLabel('Art der Frage').selectOption('choice');
    await button(page, 'Frage speichern').click();
    await expect(page.getByLabel('Frage', { exact: true })).toBeFocused();
    await check('questions with problems');
    await page.goto(hostLink);
    await button(page, 'Antworten schliessen').click();
    await expect(page.getByText('Antworten sind geschlossen.')).toBeVisible();
    await check('host with closed responses');
    await page.goto(invitation);
    await check('closed invitation');
    await page.goto(`${invitation}/reply`);
    await check('closed reply');
    await page.goto('/new');
    await settle(page);
    await open(page, 'Mehr Einstellungen');
    await page.locator('[name=rsvp_date]').fill('2020-01-01');
    await check('settings');
  }

  const DESIGNS = ['plakat', 'papiergarten', 'briefkarte'].flatMap((theme) =>
    [1, 2, 3].map((variant) => [theme, variant] as const)
  );
  for (const [theme, variant] of DESIGNS) {
    test(`has no known problem in ${theme} ${variant}`, async ({ page }) => {
      test.skip(!hasScripts(), 'axe needs JavaScript');
      test.setTimeout(120_000);
      for (const colorScheme of variant === 1 ? (['light', 'dark'] as const) : ['light' as const]) {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await forEachPage(page, theme, variant, async (name) => {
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
  }

  for (const theme of ['plakat', 'papiergarten', 'briefkarte']) {
    for (const width of [320, 360, 1280]) {
      test(`fits in ${theme} at ${width} pixels, also with large text`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width, height: 740 });
        await forEachPage(page, theme, 1, async (name) => {
          for (const size of ['100%', '200%']) {
            expect(await findOverflow(page, size), `${name} at ${size}`).toEqual([]);
          }
          await page.evaluate(() => {
            document.documentElement.style.fontSize = '';
          });
          const small = await page
            .locator('main :is(button, input:not([type=hidden]), textarea, select, summary)')
            .evaluateAll((controls) =>
              controls
                .map((control) => control.getBoundingClientRect())
                .filter(({ width, height }) => width > 0 && (width < 44 || height < 44))
                .map(({ width, height }) => `${width} x ${height}`)
            );
          expect(small, name).toEqual([]);
        });
      });
    }
  }
});
