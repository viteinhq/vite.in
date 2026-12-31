import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { PROJECT_URL } from '#lib/brand.ts';
import { useParty, type Party } from '../party.ts';

/** The link to the project, as it stands in a page. */
const link = new RegExp(`<a [^>]*href="${PROJECT_URL}"[^>]*>([^<]*)</a>`, 'g');
const linksIn = (body: string) => [...body.matchAll(link)].map(([tag, text]) => ({ tag, text }));

describe.each([
  ['without the setting', undefined, 1],
  ['with POWERED_BY=on', 'on', 1],
  ['with POWERED_BY=off', 'off', 0]
] as const)('%s', (_, POWERED_BY, expected) => {
  const party = useParty(19, () => (POWERED_BY ? { POWERED_BY } : {}));
  let published: Party;
  let draft: Party;
  beforeAll(async () => {
    published = await party.invite();
    draft = await party.invite({ status: 'draft', locale: 'de-CH' });
  });
  afterAll(() => {
    expect(party.output()).not.toContain('Unexpected error');
  });

  test(`an invitation and its preview name the project ${expected} times`, async () => {
    const invitation = linksIn((await party.get(published.address)).body);
    const preview = linksIn((await party.get(`${draft.address}/host/preview`, draft.cookie)).body);
    expect(invitation).toHaveLength(expected);
    expect(preview).toHaveLength(expected);
    for (const { tag } of [...invitation, ...preview]) {
      // The project does not learn which page the visitor comes from.
      expect(tag).toContain('rel="noreferrer"');
      expect(tag).toContain('target="_blank"');
    }
    // The language is the one of the invitation, not the one of the host.
    expect(invitation.map(({ text }) => text?.trim())).toEqual(
      Array(expected).fill('Made with vite.in')
    );
    expect(preview.map(({ text }) => text?.trim())).toEqual(
      Array(expected).fill('Erstellt mit vite.in')
    );
  });

  test('no other page does', async () => {
    const guest = await party.respond(published.address);
    for (const [path, cookie] of [
      ['/', ''],
      ['/privacy', ''],
      [`${published.address}/reply`, guest.cookie],
      ...['', '/guests', '/edit', '/image', '/questions', '/print/card', '/print/sheet'].map(
        (page) => [`${published.address}/host${page}`, published.cookie] as const
      )
    ] as const) {
      const { status, body } = await party.get(path, cookie);
      expect({ path: path.replace(published.address, ''), status }).toMatchObject({ status: 200 });
      expect(linksIn(body)).toEqual([]);
    }
  });
});
