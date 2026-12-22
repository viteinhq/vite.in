import { expect, test } from 'vitest';
import { checkWorkflow } from '../../scripts/workflows.ts';

const hash = 'a'.repeat(40);

function workflow({ on = 'pull_request', permissions = 'contents: read', uses = '', job = '' }) {
  return `on: ${on}
permissions: { ${permissions} }
jobs:
  test:
    ${job || 'runs-on: ubuntu-24.04'}
    steps:
      - uses: ${uses || `actions/checkout@${hash}`}
`;
}

test('accepts pinned actions with minimal rights', () => {
  expect(checkWorkflow(workflow({}))).toEqual([]);
  expect(checkWorkflow(workflow({ uses: `github/codeql-action/init@${hash}` }))).toEqual([]);
  expect(checkWorkflow(workflow({ job: 'permissions: { issues: write }' }))).toEqual([]);
});

test.each([
  'actions/checkout@v7',
  'actions/checkout@main',
  'actions/checkout',
  `actions/checkout@${hash.slice(1)}`,
  'docker://alpine:3',
  './vendor/action',
  './.github/../vendor/action'
])('rejects the action %s', (uses) => {
  expect(checkWorkflow(workflow({ uses }))).toEqual([expect.stringContaining('not pinned')]);
});

test('finds actions however the YAML is written', () => {
  const source = workflow({}).replace(/- uses: .*/, '- { "uses": "actions/checkout@v7" }');
  expect(checkWorkflow(source)).toEqual([expect.stringContaining('not pinned')]);
});

test('rejects an unpinned reusable workflow', () => {
  const source = workflow({ job: 'uses: other/repo/.github/workflows/build.yml@v1' });
  expect(checkWorkflow(source)).toEqual([expect.stringContaining('not pinned')]);
});

test.each(['pull_request_target', 'workflow_run'])(
  'rejects the trigger %s, which runs with the rights of the main branch',
  (trigger) => {
    for (const on of [trigger, `[push, ${trigger}]`, `{ ${trigger}: {} }`]) {
      expect(checkWorkflow(workflow({ on }))).toEqual([expect.stringContaining(trigger)]);
    }
  }
);

test('rejects broad default rights', () => {
  const message = [expect.stringContaining('top-level permissions')];
  expect(checkWorkflow(workflow({}).replace(/permissions: .*\n/, ''))).toEqual(message);
  expect(checkWorkflow(workflow({ permissions: 'contents: write' }))).toEqual(message);
  expect(checkWorkflow(workflow({ permissions: 'contents: read, issues: write' }))).toEqual(
    message
  );
});

test('rejects a blanket grant for a job', () => {
  expect(checkWorkflow(workflow({ job: 'permissions: write-all' }))).toEqual([
    expect.stringContaining('one by one')
  ]);
});
