// Loaded before the app. Causes the error that the address of this module names, on SIGUSR2.
import { writeSync } from 'node:fs';

const kind = new URL(import.meta.url).searchParams.get('kind');

const databaseError = () =>
  new Error('Failed query, params: Ada Example', {
    cause: Object.assign(new Error('Row of Grace Example'), {
      code: '23514',
      table: 'event',
      constraint: 'event_max_companions_check',
      detail: 'Failing row contains (Linus Example).'
    })
  });

const refuse = () => {
  throw databaseError();
};

/** Fills the pipe until it accepts nothing more. */
function fillPipe() {
  const { fd } = process.stderr;
  try {
    for (;;) writeSync(fd, '.'.repeat(1024));
  } catch {
    process.send?.('full');
  }
}

process.once('SIGUSR2', () => {
  switch (kind) {
    case 'rejection':
      void Promise.reject(databaseError());
      break;
    case 'rejected text':
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      void Promise.reject('Ada Example');
      break;
    case 'unreadable':
      void Promise.reject(Object.defineProperty(databaseError(), 'code', { get: refuse }));
      break;
    case 'second error':
      process.on('exit', refuse);
      setTimeout(refuse);
      break;
    case 'full pipe':
      fillPipe();
      setTimeout(refuse);
      break;
    default:
      setTimeout(refuse);
  }
});
