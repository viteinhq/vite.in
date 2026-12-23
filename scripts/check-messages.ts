import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { findProblems, type Messages } from './messages.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = (file: string): unknown => JSON.parse(readFileSync(path.join(root, file), 'utf8'));

const { locales } = read('project.inlang/settings.json') as { locales: string[] };
const files = Object.fromEntries(
  locales.map((locale) => [locale, read(`messages/${locale}.json`) as Messages])
);

const problems = findProblems(files);
for (const file of globSync('messages/*', { cwd: root })) {
  if (!locales.includes(path.basename(file, '.json'))) problems.push(`${file}: unknown language`);
}
if (Object.keys(files['en-GB'] ?? {}).length === 0) problems.push('No texts found to check.');

if (problems.length > 0) {
  console.error(['The translations are not complete:', ...problems].join('\n  '));
  process.exit(1);
}
console.log(`The texts are complete in ${locales.length} languages.`);
