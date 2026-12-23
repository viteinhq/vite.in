import { once } from 'node:events';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { afterEach, expect, test, vi } from 'vitest';
import { describeDatabaseError, migrateDatabase } from '#lib/server/db/migrate.ts';

afterEach(() => {
  vi.useRealTimers();
});

test('names code, table and constraint, but no guest data', () => {
  const cause = Object.assign(new Error('Ada'), {
    code: '23505',
    table: 'response',
    constraint: 'response_edit_token_hash_key',
    detail: 'Key (edit_token_hash)=(secret) already exists.'
  });
  const error = new DrizzleQueryError('insert', ['Ada', 'secret'], cause);
  expect(describeDatabaseError(error)).toBe(
    'code 23505, table response, constraint response_edit_token_hash_key'
  );
});

const refuse = () => {
  throw new Error('Ada');
};

test.each([
  new Error('Ada'),
  'Ada',
  null,
  undefined,
  Object.defineProperty(new Error('Ada'), 'cause', { get: refuse }),
  Object.defineProperty(new Error('Ada'), 'code', { get: refuse }),
  Object.assign(new Error('Ada'), { code: Object.create(null) as unknown }),
  new Error('Ada', { cause: new Proxy(new Error('Ada'), { get: refuse }) }),
  new Proxy(new Error('Ada'), { getPrototypeOf: refuse })
])('hides an unknown error (%#)', (error) => {
  expect(describeDatabaseError(error)).toBe('unknown error');
});

test.each(['closes the connection', 'does not answer'])(
  'reports that there is no connection when the other side %s',
  async (reaction) => {
    const sockets: Socket[] = [];
    const server = createServer((socket) => {
      sockets.push(socket.on('error', () => {}));
      if (reaction === 'closes the connection') socket.end();
      else vi.advanceTimersByTime(10_000);
    });
    await once(server.listen(0, '127.0.0.1'), 'listening');
    const { port } = server.address() as AddressInfo;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await expect(migrateDatabase(`postgres://app:Ada@127.0.0.1:${port}/vitein`)).rejects.toThrow(
        /^The database could not be migrated \(no connection to the database\)$/
      );
    } finally {
      for (const socket of sockets) socket.destroy();
      server.close();
    }
  }
);
