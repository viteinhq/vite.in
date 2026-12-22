import { parse } from 'yaml';

const PINNED_ACTION = /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/;
const PINNED_IMAGE = /^docker:\/\/[^@\s]+@sha256:[0-9a-f]{64}$/;
const LOCAL_ACTION = /^\.\/\.github\/(?!.*\.\.)/;

/** Both run with the rights and secrets of the main branch, even for a pull request from a fork. */
const FORBIDDEN_TRIGGERS = ['pull_request_target', 'workflow_run'];

type YamlMap = Record<string, unknown>;

function isMap(value: unknown): value is YamlMap {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function collectUses(node: unknown): unknown[] {
  if (Array.isArray(node)) return node.flatMap(collectUses);
  if (!isMap(node)) return [];
  return Object.entries(node).flatMap(([key, value]) =>
    key === 'uses' ? [value] : collectUses(value)
  );
}

/** Every action must be pinned to a full commit hash. Local actions live in .github, which is checked too. */
export function findUnpinnedActions(source: string): string[] {
  return collectUses(parse(source))
    .filter(
      (uses) =>
        typeof uses !== 'string' ||
        ![PINNED_ACTION, PINNED_IMAGE, LOCAL_ACTION].some((allowed) => allowed.test(uses))
    )
    .map((uses) => `action is not pinned to a full commit hash: ${JSON.stringify(uses)}`);
}

function triggers(on: unknown): unknown[] {
  if (Array.isArray(on)) return on;
  return isMap(on) ? Object.keys(on) : [on];
}

/** Rules from docs/specs/0.8 for a file in .github/workflows. Returns one message per violation. */
export function checkWorkflow(source: string): string[] {
  const workflow: unknown = parse(source);
  if (!isMap(workflow)) return ['not a workflow'];
  const problems = findUnpinnedActions(source);

  const used = triggers(workflow.on);
  for (const trigger of FORBIDDEN_TRIGGERS.filter((name) => used.includes(name))) {
    problems.push(`${trigger} gives foreign code access to secrets and must not be used`);
  }

  const { permissions } = workflow;
  if (
    !isMap(permissions) ||
    Object.keys(permissions).length !== 1 ||
    permissions.contents !== 'read'
  ) {
    problems.push('top-level permissions must be exactly "contents: read"');
  }

  for (const [name, job] of Object.entries(isMap(workflow.jobs) ? workflow.jobs : {})) {
    if (isMap(job) && 'permissions' in job && !isMap(job.permissions)) {
      problems.push(`job "${name}" must list its permissions one by one`);
    }
  }
  return problems;
}
