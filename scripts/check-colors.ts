import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { findFixedColors } from './colors.ts';

const root = path.resolve(import.meta.dirname, '..');
const TOKENS = path.join('src', 'lib', 'ui', 'tokens.css');
const files = globSync('src/**/*.{svelte,css,html,ts,js}', { cwd: root }).filter(
  (file) =>
    file !== TOKENS && !/\.test\.[tj]s$/.test(file) && !file.startsWith('src/lib/paraglide/')
);

const problems = files.flatMap((file) =>
  findFixedColors(readFileSync(path.join(root, file), 'utf8'), file).map(
    ({ line, color }) => `${file}:${line}: ${color}`
  )
);
if (files.length === 0) problems.push('No files found to check.');

if (problems.length > 0) {
  console.error(
    [`Colours belong into ${TOKENS}. Use a variable from there:`, ...problems].join('\n  ')
  );
  process.exit(1);
}
console.log(`${files.length} files use only the colours of ${TOKENS}.`);
