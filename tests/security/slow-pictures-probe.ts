import childProcess, { type ChildProcess, type SpawnOptions } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

// Counts the processes for pictures of the app, and makes them fail or wait as the test asks for.

/** What the test writes into this file: nothing, `fail`, or how many milliseconds to wait. */
const wishFile = `${process.env.DATA_DIR}-wish`;
type Spawn = (command: string, values: string[], options: SpawnOptions) => ChildProcess;
const spawn = childProcess.spawn as Spawn;

const watched: Spawn = (command, values, options) => {
  const wish = existsSync(wishFile) ? readFileSync(wishFile, 'utf8') : '';
  console.log('A process for a picture starts');
  const at = values.indexOf('--eval') + 1;
  const first =
    wish === 'fail'
      ? 'process.exit(3);'
      : `await new Promise((resolve) => setTimeout(resolve, ${Number(wish)}));`;
  return spawn(command, values.with(at, `${first}\n${values[at]}`), options);
};
childProcess.spawn = watched as typeof childProcess.spawn;
syncBuiltinESMExports();
