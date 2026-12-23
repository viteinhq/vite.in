import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { findBrokenLinks, findEnvVariables, isDocumented } from './docs.ts';

/** Set by the build environment or for the tests, not by the operator. */
const NOT_A_SETTING = new Set(['CI', 'E2E_PORT']);

const root = path.resolve(import.meta.dirname, '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const operations = read('docs/betrieb.md');
const problems: string[] = [];

const codeFiles = globSync(['src/**/*.{ts,js,svelte}', 'scripts/**/*.{ts,js}', '*.{ts,js}'], {
  cwd: root
}).filter((file) => !/\.test\.[tj]s$/.test(file));

for (const file of codeFiles) {
  const { names, dynamic } = findEnvVariables(read(file), file);
  for (const name of names) {
    if (!NOT_A_SETTING.has(name) && !isDocumented(name, operations)) {
      problems.push(`  ${file}: ${name} is missing in docs/betrieb.md`);
    }
  }
  for (const access of dynamic) {
    problems.push(`  ${file}: ${access} hides which variables are used, read them by name`);
  }
}

const docFiles = globSync('docs/**/*.md', { cwd: root });
for (const file of docFiles) {
  for (const link of findBrokenLinks(path.join(root, file), root)) {
    problems.push(`  ${file}: link leads nowhere: ${link}`);
  }
}

if (codeFiles.length === 0 || docFiles.length === 0) problems.push('  No files found to check.');

if (problems.length > 0) {
  console.error(['The documentation does not match the code:', ...problems].join('\n'));
  process.exit(1);
}
console.log(`Checked ${codeFiles.length} code files and ${docFiles.length} documents.`);
