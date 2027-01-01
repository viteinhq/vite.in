import { globSync } from 'node:fs';
import { expect, test } from 'vitest';
import { missingOf } from '../missing.ts';
import { useParty } from '../party.ts';

// The link of a host gives every right to an event. So only a few pages of the host contain its
// secret part, each for a reason, see B1 in the threat model. A new page is on this list or not.

const CONTAIN_IT = [
  // Show the link, so that the host can keep it. The first one also compares texts with it.
  ...['/host', '/host/preview'],
  // Compares the texts that leave the app with it, see B58 and B74.
  '/host/missing'
];
const ROOT = 'src/routes/e/[public_id]';

const app = useParty(19);
const { expected } = missingOf(app);

test('only the listed pages of the host contain the secret part of the host link', async () => {
  const party = await app.invite({}, [{ label: 'How do you travel?' }]);
  await expected.paste(party, 'Ada Muster + Ben Muster\nCem Beispiel');
  const guest = await app.respond(party.address, { name: 'Ada' });
  await app.query('update event set rescheduled_at = clock_timestamp() where id = $1', [party.id]);
  const draft = await app.invite({ status: 'draft' });
  const { household, id: person } = await expected.person(party, 'Ada Muster');
  const queries: Record<string, string> = {
    '/host/questions/delete': `?id=${party.questions[0]?.id}`,
    '/host/expected/household': `?id=${household.id}`,
    '/host/expected/remove': `?household=${household.id}&person=${person}`,
    '/host/guests/assign': `?id=${guest.id}`,
    '/host/guests/change': `?id=${guest.id}`,
    '/host/guests/confirm': `?id=${guest.id}`,
    '/host/guests/remove': `?id=${guest.id}`
  };
  const pages = globSync(`${ROOT.replace('[public_id]', '*')}/host/**/+{page.svelte,server.ts}`)
    .map((file) => file.slice(ROOT.length, file.lastIndexOf('/')))
    .toSorted();
  expect(pages).toEqual(expect.arrayContaining([...CONTAIN_IT, '/host/guests/export']));

  const found = new Set<string>();
  for (const page of pages) {
    const { address, cookie, token } = page === '/host/preview' ? draft : party;
    const query = queries[page] ?? '';
    const answers = [await app.get(address + page + query, cookie)];
    // What the page asks for when the host comes from another one.
    if (!page.endsWith('/export')) {
      answers.push(await app.get(`${address}${page}/__data.json${query}`, cookie));
    }
    for (const { status, body } of answers) {
      expect({ page, status }).toEqual({ page, status: 200 });
      // Compared like this, so that a failure prints no token.
      if (body.includes(token)) found.add(page);
    }
  }
  expect([...found].toSorted()).toEqual(CONTAIN_IT.toSorted());
});
