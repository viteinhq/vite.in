// Loaded before the app. Causes the error that the address of this module names: while the app reads
// its settings, or else on SIGUSR2.
import { spawnSync } from 'node:child_process';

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

/**
 * Fills the pipe of the log until it accepts nothing more. Another process does that, because this
 * one must not open `process.stderr`, which changes how it writes to the pipe. The other process
 * gets the pipe as number 3, because Node would reset the pipe for the numbers 0 to 2.
 */
function fillPipe() {
  // Goes on for the whole time, because the reader takes a first part out of the pipe.
  const fill = "for (;;) try { require('node:fs').writeSync(3, '.'.repeat(512)) } catch {}";
  // The process ends itself after a second, even if this one is gone or a write never returns.
  const helper = `
    new (require('node:worker_threads').Worker)(${JSON.stringify(fill)}, { eval: true });
    setTimeout(() => process.kill(process.pid, 'SIGKILL'), 1_000);
  `;
  spawnSync(process.execPath, ['--eval', helper], { stdio: ['ignore', 'ignore', 'ignore', 2] });
  process.send?.('full');
}

if (kind?.startsWith('settings')) {
  const { env } = process;
  process.env = new Proxy(env, {
    get(target, name) {
      if (name === 'ORIGIN') {
        process.env = env;
        if (kind === 'settings, full pipe') fillPipe();
        process.emit('uncaughtException', databaseError());
      }
      return Reflect.get(target, name) as unknown;
    }
  });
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
