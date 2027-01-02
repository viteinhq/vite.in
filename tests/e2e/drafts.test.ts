import { expect, test, type Page } from '@playwright/test';
import { Pool } from 'pg';
import { PROJECT_URL } from '#lib/brand.ts';
import { createEvent, databaseUrl, reveal } from './event.ts';

const DAY = 24 * 60 * 60 * 1000;
const dateIn = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
const TEXT = '<script>document.title = "x"</script>\n\nMehr dazu: https://party.example/a?b=c';
const EVENT = {
  title: 'Sommerfest',
  host_name: 'Lena Muster',
  start_date: dateIn(20),
  start_time: '18:00',
  location: 'Gartenhaus',
  address: 'Musterweg 1\n8000 Zürich',
  description: TEXT,
  max_companions: '3'
};

test.use({ locale: 'de-CH', timezoneId: 'Europe/Zurich' });

const hasScripts = () => test.info().project.use.javaScriptEnabled !== false;
/** Waits until the scripts have taken over, if there are any. */
const settle = async (page: Page) => {
  if (hasScripts()) await expect(page.locator('#svelte-announcer')).toHaveCount(1);
};
const fill = async (page: Page, values: Record<string, string>) => {
  for (const [name, value] of Object.entries(values)) {
    await reveal(page, name);
    await page.locator(`[name=${name}]`).fill(value);
  }
};
const showPreview = async (page: Page) => {
  await page.getByRole('button', { name: 'Vorschau ansehen' }).click();
  await expect(page).toHaveURL(/\/host\/preview$/);
};
const publish = async (page: Page) => {
  await page.getByRole('button', { name: 'Veröffentlichen' }).click();
  await expect(page).toHaveURL(/\/host$/);
};
const count = async (title: string) => {
  const pool = new Pool({ connectionString: databaseUrl() });
  try {
    const { rowCount } = await pool.query('select 1 from event where title = $1', [title]);
    return rowCount;
  } finally {
    await pool.end();
  }
};
/** An invitation as it is shown, without what only guests can use and only previews say. */
const invitation = (page: Page) =>
  page.locator('article').evaluate((article) => {
    const copy = article.cloneNode(true) as HTMLElement;
    for (const element of copy.querySelectorAll('form')) element.remove();
    // The same text in the same place, but only guests can use it. Its own test checks the rest.
    const entry = copy.querySelector('.time a');
    for (const name of ['href', 'data-sveltekit-reload', 'role', 'aria-disabled']) {
      entry?.removeAttribute(name);
    }
    for (const element of copy.querySelectorAll('p')) {
      if (element.textContent === 'Hier antworten deine Gäste.') element.remove();
    }
    for (const heading of copy.querySelectorAll('h1, h2')) {
      const same = document.createElement('h1');
      for (const { name, value } of heading.attributes) same.setAttribute(name, value);
      same.append(...heading.childNodes);
      heading.replaceWith(same);
    }
    // Server and browser write the attributes in different orders.
    for (const element of [copy, ...copy.querySelectorAll('*')]) {
      const attributes = [...element.attributes].sort((a, b) => a.name.localeCompare(b.name));
      for (const { name } of attributes) element.removeAttribute(name);
      for (const { name, value } of attributes) element.setAttribute(name, value);
    }
    // Svelte marks places in the page with comments.
    const comments = document.createTreeWalker(copy, NodeFilter.SHOW_COMMENT);
    const marks: Node[] = [];
    while (comments.nextNode()) marks.push(comments.currentNode);
    for (const mark of marks) (mark as Comment).remove();
    return {
      language: article.closest('[lang]')?.getAttribute('lang'),
      content: copy.outerHTML.replace(/\s+</g, '<')
    };
  });

for (const locale of ['de-CH', 'en-GB']) {
  test(`preview and guests see the same invitation in ${locale}`, async ({ page, browser }) => {
    await page.goto('/new');
    await settle(page);
    await fill(page, EVENT);
    await fill(page, { end_date: dateIn(21), end_time: '02:00' });
    await reveal(page, 'locale');
    await page.getByLabel('Sprache der Einladung').selectOption(locale);
    const live = hasScripts() ? await invitation(page) : undefined;
    await showPreview(page);
    // The page around the invitation follows the host.
    await expect(page.locator('html')).toHaveAttribute('lang', 'de-CH');
    await expect(
      page.getByText('Diesen Entwurf sehen nur Personen mit dem Gastgeberlink.')
    ).toBeVisible();
    const preview = await invitation(page);
    const note = locale === 'de-CH' ? 'Hier antworten' : 'This is where your guests respond';
    await expect(page.locator('article')).toContainText(note);
    const address = page.url().replace('/host/preview', '');
    await publish(page);

    const guest = await browser.newContext({
      locale: 'fr',
      javaScriptEnabled: hasScripts(),
      timezoneId: 'Asia/Tokyo'
    });
    try {
      const visit = await guest.newPage();
      await visit.goto(address);
      await expect(visit.locator('html')).toHaveAttribute('lang', locale);
      const seen = await invitation(visit);
      expect(seen.language).toBe(locale);
      expect(seen.content).toContain('Sommerfest');
      const calendar = locale === 'de-CH' ? 'In den Kalender' : 'Add to calendar';
      expect(seen.content).toContain(`${calendar}</a>`);
      const english = 'This is where your guests respond.';
      const without = (content: string) =>
        content.replace(new RegExp(`<p[^>]*>${english}</p>`), '');
      expect({ ...preview, content: without(preview.content) }).toEqual(seen);
      if (live) expect({ ...live, content: without(live.content) }).toEqual(seen);
    } finally {
      await guest.close();
    }
  });
}

test('going back from the preview changes the same draft', async ({ page }) => {
  const title = `Zurück ${crypto.randomUUID()}`;
  await page.goto('/new');
  await settle(page);
  await fill(page, { ...EVENT, title });
  await showPreview(page);
  const address = page.url();
  for (const next of [`${title} 2`, `${title} 3`]) {
    await page.goBack();
    await settle(page);
    // Everything is still there.
    for (const [name, value] of Object.entries(EVENT)) {
      if (name !== 'title') await expect(page.locator(`[name=${name}]`)).toHaveValue(value);
    }
    await fill(page, { title: next });
    await showPreview(page);
    expect(page.url()).toBe(address);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(next);
  }
  expect([await count(title), await count(`${title} 2`), await count(`${title} 3`)]).toEqual([
    ...[0, 0, 1]
  ]);

  // Once it is published, going back leads to the page of the host or to a form for that event.
  await publish(page);
  await page.goto('/new');
  await expect(page.locator('[name=title]')).toHaveValue('');
});

test('going back leads to each of two invitations, also when one is published', async ({
  page
}) => {
  const title = `Zwei ${crypto.randomUUID()}`;
  const forms: string[] = [];
  const previews: string[] = [];
  for (const name of ['A', 'B']) {
    await page.goto('/new');
    await settle(page);
    forms.push(page.url());
    await fill(page, { ...EVENT, title: `${title} ${name}` });
    await showPreview(page);
    previews.push(page.url());
  }
  await page.goto(forms[0] ?? '');
  await settle(page);
  await fill(page, { title: `${title} A2` });
  await showPreview(page);
  expect(page.url()).toBe(previews[0]);
  await publish(page);
  await page.goto(forms[0] ?? '');
  expect(page.url()).toBe(previews[0]?.replace('/preview', ''));
  await page.goto(forms[1] ?? '');
  await expect(page.locator('[name=title]')).toHaveValue(`${title} B`);
  expect([
    await count(`${title} A`),
    await count(`${title} A2`),
    await count(`${title} B`)
  ]).toEqual([...[0, 1, 1]]);
});

test('a text that is too long comes back whole with its problem', async ({ page }) => {
  // Longer than allowed, as a program for texts would paste it.
  for (const [name, text, problem] of [
    ['title', 'Fest '.repeat(30).trim(), 'höchstens 120 Zeichen'],
    ['host_name', 'Lena '.repeat(20).trim(), 'höchstens 80 Zeichen'],
    ['location', 'Garten '.repeat(15).trim(), 'höchstens 80 Zeichen'],
    ['description', 'Apéro 🎉'.repeat(644), 'höchstens 4000 Zeichen'],
    ['address', 'Weg 🎉'.repeat(120), 'höchstens 500 Zeichen']
  ] as const) {
    await page.goto('/new');
    await settle(page);
    await fill(page, { ...EVENT, [name]: '' });
    const field = page.locator(`[name=${name}]`);
    // Unlike `fill`, this respects `maxlength` the way pasting does.
    await field.focus();
    await page.keyboard.insertText(text);
    await expect(field).toHaveValue(text);
    await page.getByRole('button', { name: 'Vorschau ansehen' }).click();
    await expect(field).toHaveAccessibleDescription(new RegExp(problem));
    await expect(field).toBeFocused();
  }
  // As long as allowed, with emojis only.
  await page.goto('/new');
  await settle(page);
  await fill(page, { ...EVENT, title: '' });
  await page.locator('[name=title]').focus();
  await page.keyboard.insertText('🎉'.repeat(120));
  await showPreview(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('🎉'.repeat(120));
});

test('text of the host is only text', async ({ page }) => {
  await page.goto('/new');
  await settle(page);
  await fill(page, EVENT);
  await showPreview(page);
  const check = async () => {
    const description = page.locator('article .description');
    // The text as it appears, with its lines.
    expect(await description.innerText()).toBe(TEXT);
    await expect(description.locator('*')).toHaveCount(0);
    expect(await page.title()).not.toBe('x');
  };
  await check();
  const address = page.url().replace('/host/preview', '');
  await publish(page);
  await page.goto(address);
  await check();
});

test('nothing connects to another server before a click on a link', async ({
  context,
  baseURL
}) => {
  const outside: { url: string; referrer: string | undefined }[] = [];
  await context.route(
    (url) => url.origin !== baseURL,
    async (route) => {
      const request = route.request();
      outside.push({ url: request.url(), referrer: (await request.allHeaders()).referer });
      await route.fulfill({ body: 'elsewhere' });
    }
  );
  const page = await context.newPage();
  await page.goto('/');
  await page.goto('/new');
  await settle(page);
  await fill(page, EVENT);
  await showPreview(page);
  const address = page.url().replace('/host/preview', '');
  await publish(page);
  await page.goto(address, { waitUntil: 'networkidle' });
  const links = page.locator('article a[target=_blank]');
  await expect(links).toHaveCount(3);
  await expect(links.last()).toHaveText('Erstellt mit vite.in');
  // The only other link leads to the own server.
  const calendar = page.locator('article a:not([target=_blank])');
  await expect(calendar).toHaveCount(1);
  await calendar.hover();
  await calendar.focus();
  const download = page.waitForEvent('download');
  await calendar.click();
  expect(new URL((await download).url()).origin).toBe(baseURL);
  for (const link of [links.first(), links.last()]) {
    await link.hover();
    await link.focus();
  }
  await page.waitForTimeout(300);
  expect(outside).toEqual([]);

  for (const index of [0, 1, 2]) {
    const opened = context.waitForEvent('page');
    await links.nth(index).click();
    await expect((await opened).getByText('elsewhere')).toBeVisible();
    expect(await (await opened).evaluate(() => window.opener === null)).toBe(true);
  }
  expect(outside.filter(({ url }) => !url.includes('favicon'))).toEqual([
    {
      url: 'https://www.google.com/maps/search/?api=1&query=Musterweg+1%2C+8000+Z%C3%BCrich',
      referrer: undefined
    },
    {
      url: 'https://www.openstreetmap.org/search?query=Musterweg+1%2C+8000+Z%C3%BCrich',
      referrer: undefined
    },
    { url: PROJECT_URL, referrer: undefined }
  ]);
});

test('a draft whose start has passed explains itself and leads to the form', async ({ page }) => {
  const { hostLink } = await createEvent({ status: 'draft', locale: 'de-CH' });
  await page.goto(hostLink);
  await expect(page).toHaveURL(/\/host\/preview$/);
  const address = page.url().replace('/host/preview', '');
  const pool = new Pool({ connectionString: databaseUrl() });
  try {
    await pool.query(
      "update event set starts_at = now() - interval '1 minute' where public_id = $1",
      [address.split('/').pop()]
    );
  } finally {
    await pool.end();
  }
  await page.getByRole('button', { name: 'Veröffentlichen' }).click();
  const notice = page.getByRole('alert');
  await expect(notice).toContainText('Der Beginn liegt nicht mehr in der Zukunft.');
  await expect(notice).toBeFocused();
  await page.getByRole('link', { name: 'Bearbeiten' }).click();
  await fill(page, { start_date: dateIn(5) });
  await showPreview(page);
  await publish(page);
});

test.describe('areas that most people do not need', () => {
  const end = (page: Page) => page.locator('[name=end_date]');
  const zone = (page: Page) => page.locator('[name=time_zone]');

  test('are open without JavaScript', async ({ page, javaScriptEnabled }) => {
    test.skip(javaScriptEnabled !== false);
    await page.goto('/new');
    await expect(end(page)).toBeVisible();
    await expect(zone(page)).toBeVisible();
    await expect(page.locator('summary').first()).toBeHidden();
    await expect(page.getByRole('button', { name: 'Vorschau', exact: true })).toBeHidden();
  });

  test.describe('with JavaScript', () => {
    test.skip(({ javaScriptEnabled }) => javaScriptEnabled === false, 'Needs scripts');

    test('open with a click, also before the scripts arrive', async ({ page }) => {
      let release = () => {};
      const begun = new Promise<void>((resolve) => (release = resolve));
      await page.route(/\.js$/, async (route) => {
        await begun;
        await route.continue();
      });
      await page.goto('/new', { waitUntil: 'commit' });
      await expect(end(page)).toBeHidden();
      await page.locator('summary').first().click();
      await end(page).fill(dateIn(21));
      await expect(zone(page)).toBeHidden();
      release();
      await settle(page);
      await expect(end(page)).toBeVisible();
      await expect(end(page)).toHaveValue(dateIn(21));
      await expect(zone(page)).toBeHidden();
    });

    test('are open when they contain something', async ({ page }) => {
      const { hostLink } = await createEvent({
        locale: 'de-CH',
        endsAt: new Date(Date.now() + 8 * DAY)
      });
      await page.goto(hostLink);
      await page.getByRole('link', { name: 'Einladung bearbeiten' }).click();
      await settle(page);
      await expect(end(page)).toBeVisible();
      await expect(zone(page)).toBeHidden();
    });

    test('are open when the browser fills them in again', async ({ page }) => {
      await page.goto('/new');
      await settle(page);
      await page.locator('summary').first().click();
      await end(page).fill(dateIn(21));
      await page.goto('/');
      await page.goBack();
      await settle(page);
      await expect(end(page)).toHaveValue(dateIn(21));
      await expect(end(page)).toBeVisible();
      await expect(zone(page)).toBeHidden();
    });

    test('open when the browser misses something inside', async ({ page }) => {
      await page.goto('/new');
      await settle(page);
      await fill(page, EVENT);
      await expect(zone(page)).toBeHidden();
      await zone(page).evaluate((field) => {
        (field as HTMLSelectElement).selectedIndex = -1;
      });
      await page.getByRole('button', { name: 'Vorschau ansehen' }).click();
      await expect(zone(page)).toBeFocused();
      await expect(page).toHaveURL(/\/new\?/);
    });
  });
});

test.describe('the live preview', () => {
  test.skip(({ javaScriptEnabled }) => javaScriptEnabled === false, 'Needs scripts');
  const live = (page: Page) => page.getByRole('region', { name: 'Vorschau' });

  test('follows every field and sends nothing', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/new', { waitUntil: 'networkidle' });
    const requests: string[] = [];
    page.on('request', (request) => {
      requests.push(`${request.method()} ${request.url()} ${request.postData() ?? ''}`);
    });
    await expect(live(page)).toContainText('Titel deiner Einladung');
    await expect(live(page)).toContainText('Datum und Uhrzeit');
    await fill(page, EVENT);
    for (const text of ['Sommerfest', 'Es lädt ein: Lena Muster', '18:00 Uhr', 'Gartenhaus']) {
      await expect(live(page)).toContainText(text);
    }
    expect(await live(page).locator('.description').innerText()).toBe(TEXT);
    await reveal(page, 'time_zone');
    await page.getByLabel('Zeitzone').selectOption('Asia/Tokyo');
    await expect(live(page)).toContainText('Ortszeit Asia/Tokyo');
    await page.getByLabel('Sprache der Einladung').selectOption('en-GB');
    await expect(live(page)).toContainText('Hosted by Lena Muster');
    await expect(live(page).locator('[lang]')).toHaveAttribute('lang', 'en-GB');
    await page.waitForLoadState('networkidle');
    // Fonts may still arrive. They are files of the app and say nothing about the form.
    expect(requests.filter((request) => !/^GET \S+\/_app\/\S+ $/.test(request))).toEqual([]);
    expect(
      await page.evaluate(() => [
        localStorage.length,
        sessionStorage.length,
        location.search.length
      ])
    ).toEqual([0, expect.any(Number), '?form='.length + 36]);
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('Sommerfest');
  });

  test('that is higher than the form moves none of its fields', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/new');
    await settle(page);
    await page.evaluate(() => document.fonts.ready);
    await fill(page, { ...EVENT, description: '' });
    const places = () =>
      page.locator('form:has([name=title]) > *:not([type=hidden])').evaluateAll((blocks) =>
        blocks.map((block) => {
          const { top, height } = block.getBoundingClientRect();
          return [top + scrollY, height];
        })
      );
    const before = await places();
    const form = page.locator('form:has([name=title])');
    const description = page.locator('[name=description]');
    await description.focus();
    const top = () => description.evaluate((field) => field.getBoundingClientRect().top);
    const start = await top();
    for (let line = 0; line < 60; line++) {
      await page.keyboard.insertText(`Zeile ${line}\n`);
      expect(await top()).toBe(start);
    }
    const height = async (locator: typeof form) => (await locator.boundingBox())?.height ?? 0;
    expect(await height(live(page).locator('article'))).toBeGreaterThan(
      (await height(form.locator('..'))) - 5
    );
    expect(await places()).toEqual(before);

    // A message stands directly below its field, too, and both are visible.
    await page.locator('[name=start_date]').fill('2020-01-01');
    await page.getByRole('button', { name: 'Vorschau ansehen' }).click();
    const problem = page.getByText('Der Beginn muss in der Zukunft liegen.');
    await expect(problem).toBeInViewport({ ratio: 1 });
    await expect(page.locator('[name=start_date]')).toBeInViewport({ ratio: 0.95 });
    const [field, message] = [
      await page.locator('[name=start_date]').boundingBox(),
      await problem.boundingBox()
    ];
    expect((message?.y ?? 0) - (field?.y ?? 0) - (field?.height ?? 0)).toBeLessThan(24);
  });

  test('stays visible beside the form while scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto('/new');
    await settle(page);
    await fill(page, { ...EVENT, address: '', description: '' });
    const title = page.locator('[name=title]');
    const heading = live(page).getByRole('heading', { name: EVENT.title });
    // Filling in the form has scrolled to its end. The preview is higher than this window.
    await page.evaluate(() => scrollTo(0, 0));
    await expect(heading).toBeInViewport({ ratio: 1 });
    await page.mouse.move(300, 300);
    await page.mouse.wheel(0, 650);
    await expect(title).not.toBeInViewport();
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect.poll(async () => (await live(page).boundingBox())?.y).toBe(0);
  });

  test('takes turns with the form on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/new');
    await settle(page);
    const title = page.locator('[name=title]');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await title.fill('Sommerfest');
    await expect(live(page)).toBeHidden();
    await expect(button('Formular')).toHaveAttribute('aria-pressed', 'true');
    await button('Vorschau').click();
    await expect(live(page).getByRole('heading', { name: 'Sommerfest' })).toBeVisible();
    await expect(title).toBeHidden();
    await expect(button('Vorschau')).toHaveAttribute('aria-pressed', 'true');
    await button('Formular').click();
    await expect(title).toHaveValue('Sommerfest');
    await expect(live(page)).toBeHidden();
  });

  test('moves nothing on the page when the scripts arrive', async ({ page }) => {
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      let release = () => {};
      const begun = new Promise<void>((resolve) => (release = resolve));
      await page.route(/\.js$/, async (route) => {
        await begun;
        await route.continue();
      });
      await page.goto('/new', { waitUntil: 'commit' });
      // Without its styles, the page has other places. The fonts only begin to load with them.
      await page.waitForFunction(() => {
        const styles = [...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')];
        return (
          document.readyState !== 'loading' &&
          styles.length > 0 &&
          styles.every(({ sheet }) => sheet !== null)
        );
      });
      await page.evaluate(() => document.fonts.ready);
      const place = () =>
        page.locator('form:has([name=title])').evaluate((form) => {
          const { x, y, width } = form.getBoundingClientRect();
          return { x, y, width };
        });
      await expect(page.getByRole('button', { name: 'Vorschau ansehen' })).toBeVisible();
      const before = await place();
      release();
      await settle(page);
      expect(await place()).toEqual(before);
      await page.unroute(/\.js$/);
    }
  });
});
