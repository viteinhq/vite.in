import { expect, type Browser } from '@playwright/test';

/** What a person reads, in both languages. */
const TEXTS = {
  'de-CH': {
    create: 'Einladung erstellen',
    title: 'Titel',
    host: 'Dein Name',
    start: 'Beginn',
    date: 'Datum',
    time: 'Uhrzeit',
    zone: 'Zeitzone',
    place: 'Ort (freiwillig)',
    companions: 'Begleitpersonen pro Antwort',
    publish: 'Veröffentlichen',
    addEnd: 'Ende hinzufügen',
    end: 'Ende (freiwillig)',
    more: 'Mehr Einstellungen',
    language: 'Sprache der Einladung',
    address: 'Adresse (freiwillig)',
    description: 'Beschreibung (freiwillig)',
    preview: 'Vorschau ansehen',
    edit: 'Bearbeiten',
    editInvitation: 'Einladung bearbeiten',
    save: 'Änderungen speichern',
    draft: 'Diesen Entwurf sehen nur Personen mit dem Gastgeberlink.',
    past: 'Der Beginn muss in der Zukunft liegen.',
    lost: 'Geht er verloren, lässt er sich nicht wiederherstellen.',
    invited: 'Es lädt ein: Lena Muster',
    name: 'Dein Name',
    yes: 'Ja',
    no: 'Nein',
    maybe: 'Vielleicht',
    age: 'Du bist',
    adults: 'Erwachsene',
    children: 'Kinder',
    tooMany: 'zusammen höchstens 3',
    send: 'Antwort senden',
    change: 'Antwort ändern',
    another: 'Für jemand anderen antworten',
    three: '2 Erwachsene, 2 Kinder',
    nobody: '0 Erwachsene, 0 Kinder',
    maybeOne: '0 Erwachsene, 1 Kind',
    guests: 'Gästeliste ansehen',
    add: 'Gast eintragen',
    guestName: 'Name',
    added: 'Der Gast ist eingetragen.',
    byHost: 'von dir eingetragen',
    correct: 'Korrigieren',
    saveCorrection: 'Korrektur speichern',
    takeOut: 'Entfernen',
    takeOutButton: 'Antwort entfernen',
    back: 'Zurück zur Verwaltung',
    remove: 'Event löschen',
    count: '2 Antworten',
    warning: 'Deine Gäste werden nicht benachrichtigt.',
    deleted: 'Event gelöscht',
    missing: 'Seite nicht gefunden',
    kept: (date: string) => `Deine Angaben bleiben bis ${date} gespeichert.`
  },
  'en-GB': {
    create: 'Create an invitation',
    title: 'Title',
    host: 'Your name',
    start: 'Start',
    date: 'Date',
    time: 'Time',
    zone: 'Time zone',
    place: 'Place (optional)',
    companions: 'Companions per response',
    publish: 'Publish',
    addEnd: 'Add an end',
    end: 'End (optional)',
    more: 'More settings',
    language: 'Language of the invitation',
    address: 'Address (optional)',
    description: 'Description (optional)',
    preview: 'Show preview',
    edit: 'Edit',
    editInvitation: 'Edit the invitation',
    save: 'Save changes',
    draft: 'Only people with the host link can see this draft.',
    past: 'The start must be in the future.',
    lost: 'If it gets lost, it cannot be restored.',
    invited: 'Hosted by Lena Muster',
    name: 'Your name',
    yes: 'Yes',
    no: 'No',
    maybe: 'Maybe',
    age: 'You are',
    adults: 'Adults',
    children: 'Children',
    tooMany: '3 in total at most',
    send: 'Send response',
    change: 'Change response',
    another: 'Respond for somebody else',
    three: '2 adults, 2 children',
    nobody: '0 adults, 0 children',
    maybeOne: '0 adults, 1 child',
    guests: 'Show the guest list',
    add: 'Add a guest',
    guestName: 'Name',
    added: 'The guest has been added.',
    byHost: 'added by you',
    correct: 'Correct',
    saveCorrection: 'Save the correction',
    takeOut: 'Remove',
    takeOutButton: 'Remove the response',
    back: 'Back to your event',
    remove: 'Delete event',
    count: '2 responses',
    warning: 'Your guests are not notified.',
    deleted: 'Event deleted',
    missing: 'Page not found',
    kept: (date: string) => `Your details are kept until ${date}.`
  }
};
export const LOCALES = Object.keys(TEXTS) as (keyof typeof TEXTS)[];

interface Options {
  origin: string;
  locale: keyof typeof TEXTS;
  javaScriptEnabled?: boolean;
  /** The setting of the operator. */
  retentionDays?: number;
  title?: string;
}

/**
 * The shortest way through the whole app, with one browser for the host and one for the guest:
 * invite, preview, edit, publish, respond, change, count and delete. Returns the addresses that no longer work at the end.
 */
export async function travel(browser: Browser, options: Options): Promise<string[]> {
  const { origin, locale, javaScriptEnabled = false, retentionDays = 30 } = options;
  const { title = 'Sommerfest im Garten' } = options;
  const t = TEXTS[locale];
  const settings = { baseURL: origin, javaScriptEnabled, locale, timezoneId: 'Europe/Zurich' };
  const [hosting, visiting] = [
    await browser.newContext(settings),
    await browser.newContext(settings)
  ];
  const day = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const inputDate = (date: Date) => date.toISOString().slice(0, 10);
  // The event starts at noon in Zurich, so both have the same date everywhere in Europe.
  const readable = (date: Date) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: 'UTC' }).format(date);
  try {
    const host = await hosting.newPage();
    await host.goto('/');
    await host.getByRole('link', { name: t.create }).click();
    const button = (name: string) => host.getByRole('button', { name, exact: true });

    // Without JavaScript every area is open. With it, most people do not need two of them.
    for (const [area, label] of [
      [t.addEnd, host.getByRole('group', { name: t.end, exact: true })],
      [t.more, host.getByLabel(t.language)]
    ] as const) {
      const summary = host.locator('summary', { hasText: area });
      await expect(summary).toBeVisible({ visible: javaScriptEnabled });
      await expect(label).toBeVisible({ visible: !javaScriptEnabled });
      if (javaScriptEnabled) await summary.click();
      await expect(label).toBeVisible();
    }

    // 1 Create: the form comes back with everything that was entered, and names the problem.
    await expect(host.getByLabel(t.language)).toHaveValue(locale);
    await expect(host.getByLabel(t.zone)).toHaveValue('Europe/Zurich');
    await host.getByLabel(t.title, { exact: true }).fill(title);
    await host.getByLabel(t.host, { exact: true }).fill('Lena Muster');
    const start = host.getByRole('group', { name: t.start, exact: true });
    await start.getByLabel(t.date).fill(inputDate(day(-2)));
    await start.getByLabel(t.time).fill('12:00');
    await host.getByLabel(t.place).fill('Gartenhaus');
    await host.getByRole('spinbutton', { name: t.companions }).fill('3');
    await host.getByLabel(t.address).fill('Musterweg 1\n8000 Zürich');
    const description = 'Mit Kuchen.\n\nMehr dazu: https://party.example';
    await host.getByLabel(t.description).fill(description);
    await button(t.preview).click();
    await expect(start.getByLabel(t.date)).toHaveAccessibleDescription(new RegExp(t.past));
    await expect(host.getByLabel(t.title, { exact: true })).toHaveValue(title);
    await expect(host.getByLabel(t.host, { exact: true })).toHaveValue('Lena Muster');
    await expect(start.getByLabel(t.time)).toHaveValue('12:00');
    await expect(host.getByLabel(t.place)).toHaveValue('Gartenhaus');
    await expect(host.getByRole('spinbutton', { name: t.companions })).toHaveValue('3');
    await expect(host.getByLabel(t.address)).toHaveValue('Musterweg 1\n8000 Zürich');
    await expect(host.getByLabel(t.description)).toHaveValue(description);
    await start.getByLabel(t.date).fill(inputDate(day(14)));

    // 2 Preview: only the host sees the draft, and can still change it.
    await button(t.preview).click();
    await expect(host).toHaveURL(/\/host\/preview$/);
    const heading = host.getByRole('heading', { level: 1 });
    await expect(heading).toHaveText(title);
    await expect(host.getByText(t.draft)).toBeVisible();
    await expect(host.getByText(t.lost)).toBeVisible();
    await expect(host.getByText(t.invited)).toBeVisible();
    expect(await host.locator('article .description').innerText()).toBe(description);
    const stranger = await visiting.newPage();
    const draft = host.url().replace('/host/preview', '');
    expect((await stranger.goto(draft))?.status()).toBe(404);
    await stranger.close();
    await host.getByRole('link', { name: t.edit, exact: true }).click();
    await expect(host.getByLabel(t.description)).toHaveValue(description);
    await expect(start.getByLabel(t.date)).toHaveValue(inputDate(day(14)));
    await host.getByLabel(t.title, { exact: true }).fill(`${title} 2`);
    await button(t.preview).click();
    await expect(heading).toHaveText(`${title} 2`);
    await expect(host).toHaveURL(`${draft}/host/preview`);

    // Publish: the page of the host shows both links, and leads to the form once more.
    await button(t.publish).click();
    await expect(host).toHaveURL(`${draft}/host`);
    await host.getByRole('link', { name: t.editInvitation }).click();
    await expect(host.getByLabel(t.title, { exact: true })).toHaveValue(`${title} 2`);
    await host.getByLabel(t.title, { exact: true }).fill(title);
    await button(t.save).click();
    await expect(host).toHaveURL(`${draft}/host`);
    await expect(heading).toHaveText(title);
    await expect(host.getByText(t.lost)).toBeVisible();
    const links = host.getByRole('link', { name: /^https?:/ });
    await expect(links).toHaveCount(2);
    const [invitation = '', hostLink = ''] = await links.allTextContents();
    // Compared this way, a failure prints no secret link.
    expect(invitation.startsWith(`${origin}/e/`)).toBe(true);
    expect(hostLink.startsWith(`${origin}/h/`)).toBe(true);

    // 3 Respond: with too many companions, then with three.
    const guest = await visiting.newPage();
    const field = (name: string) => guest.getByLabel(name, { exact: true });
    const send = (name: string) => guest.getByRole('button', { name, exact: true }).click();
    await guest.goto(invitation);
    await expect(guest.getByText(t.invited)).toBeVisible();
    await expect(guest.getByText(readable(day(14)))).toBeVisible();
    await expect(guest.getByText(t.kept(readable(day(14 + retentionDays))))).toBeVisible();
    await field(t.name).fill('Mia Beispiel');
    await field(t.yes).check();
    await field(t.adults).fill('1');
    // Browsers respect the maximum, other programs may not.
    await guest.locator('input[type=number]').evaluateAll((inputs) => {
      for (const input of inputs) input.removeAttribute('max');
    });
    await field(t.children).fill('3');
    await send(t.send);
    await expect(field(t.children)).toHaveAccessibleDescription(new RegExp(t.tooMany));
    await expect(field(t.name)).toHaveValue('Mia Beispiel');
    await expect(field(t.adults)).toHaveValue('1');
    await field(t.children).fill('2');
    await send(t.send);
    const row = guest.getByRole('listitem');
    await expect(row).toContainText('Mia Beispiel');
    await expect(row).toContainText(t.three);
    const responseLink = (await guest.locator('section a').textContent()) ?? '';
    expect(responseLink.startsWith(`${origin}/r/`)).toBe(true);

    // 5 Overview: adults and children are separate.
    const reload = async () => {
      await host.goto(hostLink);
      return host.locator('.key-figure');
    };
    const figures = await reload();
    await expect(figures.locator('strong')).toHaveText('4');
    await expect(figures).toContainText(t.three);

    // 4 Change: on another device, the link of the guest leads to the response.
    await visiting.clearCookies();
    await guest.goto(responseLink);
    await field(t.no).check();
    await send(t.change);
    await expect(row).toContainText(t.no);
    await expect(row).not.toContainText(t.three);
    await reload();
    await expect(figures.locator('strong')).toHaveText('0');
    await expect(figures.getByText(t.nobody, { exact: true })).toBeVisible();

    // Another response, for a child.
    await guest.getByRole('link', { name: t.another }).click();
    await expect(field(t.name)).toHaveValue('');
    await field(t.name).fill('Noah Beispiel');
    await field(t.maybe).check();
    await field(t.age).selectOption('child');
    await send(t.send);
    await expect(row).toContainText('Noah Beispiel');
    await reload();
    await expect(figures.locator('strong')).toHaveText('0');
    await expect(figures).toContainText(t.maybeOne);
    // The names are one tap away.
    await host.getByRole('link', { name: t.guests }).click();
    await expect(host).toHaveURL(`${draft}/host/guests`);
    await expect(figures).toContainText(t.maybeOne);
    await expect(host.getByText('Mia Beispiel')).toBeVisible();
    await host.getByRole('link', { name: t.add, exact: true }).click();

    // Somebody has told the host in person. The entry can be corrected and removed again.
    const choose = (name: string) => host.getByLabel(name, { exact: true });
    await choose(t.guestName).fill('Tante Rosa');
    await choose(t.yes).check();
    await choose(t.adults).fill('1');
    await button(t.add).click();
    await expect(host.getByRole('status')).toContainText(t.added);
    await expect(figures.locator('strong')).toHaveText('2');
    const rosa = host.getByRole('listitem').filter({ hasText: 'Tante Rosa' });
    await expect(rosa).toContainText(t.byHost);
    await rosa.getByRole('link', { name: t.correct }).click();
    await choose(t.maybe).check();
    await button(t.saveCorrection).click();
    await expect(figures.locator('strong')).toHaveText('0');
    await rosa.getByRole('link', { name: t.takeOut }).click();
    await expect(host.getByText('Tante Rosa')).toBeVisible();
    await button(t.takeOutButton).click();
    await expect(rosa).toHaveCount(0);
    await host.getByRole('link', { name: t.back }).click();

    // 6 Delete: a page asks first, and visiting it deletes nothing.
    await host.getByRole('link', { name: t.remove }).click();
    await expect(host.getByText(title)).toBeVisible();
    await expect(host.getByText(t.count)).toBeVisible();
    await expect(host.getByText(t.warning)).toBeVisible();
    expect((await guest.goto(invitation))?.status()).toBe(200);
    await button(t.remove).click();
    await expect(host.getByRole('heading', { level: 1 })).toHaveText(t.deleted);
    expect(host.url()).toBe(`${origin}/deleted`);
    expect(await host.content()).not.toContain(title);
    const gone = [invitation, hostLink, responseLink, `${invitation}/host`, `${invitation}/reply`];
    for (const [index, address] of gone.entries()) {
      const answer = await guest.goto(address);
      expect({ index, status: answer?.status() }).toEqual({ index, status: 404 });
      await expect(guest.getByRole('heading')).toHaveText(t.missing);
    }
    return gone;
  } finally {
    await Promise.all([hosting.close(), visiting.close()]);
  }
}
