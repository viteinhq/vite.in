import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { checkWorkflow, findUnpinnedActions } from './workflows.ts';

const root = path.resolve(import.meta.dirname, '..');
const files = readdirSync(path.join(root, '.github'), { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.ya?ml$/.test(file))
  .map((file) => path.join('.github', file));
const isWorkflow = (file: string) => path.dirname(file) === path.join('.github', 'workflows');

const problems = files.flatMap((file) => {
  const source = readFileSync(path.join(root, file), 'utf8');
  const found = isWorkflow(file) ? checkWorkflow(source) : findUnpinnedActions(source);
  return found.map((problem) => `  ${file}: ${problem}`);
});

if (!files.some(isWorkflow)) problems.push('  No workflows found in .github/workflows.');

if (problems.length > 0) {
  console.error(['These workflow files break the rules:', ...problems].join('\n'));
  process.exit(1);
}
console.log(`${files.length} files in .github follow the workflow rules.`);
