import { expect, test } from 'vitest';
import { answersTo, useParty } from '../party.ts';

const app = useParty(19);

test('the log of a failed answer names neither the answer nor the guest', async () => {
  const party = await app.invite({}, [{ label: 'Hidden question', type: 'diet' }]);
  const guest = await app.respond(party.address);
  await app.query(`create function refuse() returns trigger language plpgsql as
    $$ begin raise exception 'Refused %', new.value using detail = new.value; end $$`);
  await app.query(
    'create trigger refuse before insert on answer for each row execute function refuse()'
  );
  const fields = { name: 'Vanishing', ...answersTo(party.questions, 'Secret nuts') };
  const added = await app.respond(party.address, fields);
  const changed = await app.change(guest, fields);
  for (const { status, body } of [added.answer, changed]) {
    expect(status).toBe(500);
    expect(body).not.toMatch(/Secret nuts|Refused/);
  }
  await expect.poll(() => app.output().split('code P0001').length - 1).toBe(2);
  expect(app.output()).not.toMatch(/Secret nuts|Refused|Vanishing|Hidden question|Mia/);
});
