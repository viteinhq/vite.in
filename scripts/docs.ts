import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ENV_NAME = /^[A-Z][A-Z0-9_]*$/;
const ENV_MODULE = /^\$(app\/env|env\/static)\/(private|public)$/;

/** True for `env`, `process.env` and the like, but not for Vite's `import.meta.env`. */
function isEnvObject(node: ts.Node): boolean {
  if (ts.isIdentifier(node)) return node.text === 'env';
  return (
    ts.isPropertyAccessExpression(node) &&
    node.name.text === 'env' &&
    !ts.isMetaProperty(node.expression)
  );
}

function propertyName(node: ts.Node | undefined): string | undefined {
  return node && (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) ? node.text : undefined;
}

/**
 * Finds the environment variables a TypeScript, JavaScript or Svelte file reads or declares.
 * `dynamic` lists reads from process.env whose name is computed and therefore cannot be checked.
 */
export function findEnvVariables(source: string, file: string) {
  const code = file.endsWith('.svelte')
    ? [...source.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n;')
    : source;
  const names = new Set<string>();
  const dynamic: string[] = [];
  const add = (name: string | undefined) => {
    if (name && ENV_NAME.test(name)) names.add(name);
  };

  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && isEnvObject(node.expression)) {
      add(node.name.text);
    } else if (ts.isElementAccessExpression(node) && isEnvObject(node.expression)) {
      if (ts.isStringLiteralLike(node.argumentExpression)) add(node.argumentExpression.text);
      else dynamic.push(node.getText());
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.initializer &&
      isEnvObject(node.initializer)
    ) {
      for (const item of node.name.elements) add(propertyName(item.propertyName ?? item.name));
    } else if (
      ts.isImportDeclaration(node) &&
      ENV_MODULE.test(propertyName(node.moduleSpecifier) ?? '')
    ) {
      const bindings = node.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) {
        for (const item of bindings.elements) add(propertyName(item.propertyName ?? item.name));
      }
    } else if (
      ts.isCallExpression(node) &&
      propertyName(node.expression) === 'defineEnvVars' &&
      node.arguments[0] &&
      ts.isObjectLiteralExpression(node.arguments[0])
    ) {
      for (const item of node.arguments[0].properties) add(propertyName(item.name));
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('code.ts', code, ts.ScriptTarget.Latest, true));
  return { names: [...names], dynamic };
}

/** A variable counts as documented when it appears as inline code, such as `ORIGIN`. */
export function isDocumented(name: string, markdown: string): boolean {
  return markdown.includes(`\`${name}\``);
}

function withoutCodeBlocks(markdown: string): string {
  return markdown.replace(/^ *(```|~~~)[\s\S]*?^ *\1.*$/gm, '');
}

function anchors(markdown: string): Set<string> {
  const result = new Set<string>();
  for (const [, heading = ''] of withoutCodeBlocks(markdown).matchAll(/^#{1,6} +(.+?)[ #]*$/gm)) {
    // The same rule GitHub uses to turn a heading into an anchor.
    const base = heading
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}_ -]/gu, '')
      .replaceAll(' ', '-');
    let anchor = base;
    for (let n = 1; result.has(anchor); n++) anchor = `${base}-${n}`;
    result.add(anchor);
  }
  return result;
}

/** Returns the internal links of a Markdown file whose file or heading does not exist. */
export function findBrokenLinks(file: string, root: string): string[] {
  const text = withoutCodeBlocks(readFileSync(file, 'utf8')).replace(/`[^`\n]*`/g, '');
  const targets = [
    ...text.matchAll(/\]\(\s*(?:<([^>]*)>|([^)\s]+))/g),
    ...text.matchAll(/^ {0,3}\[[^\]]+\]:\s*(?:<([^>]*)>|(\S+))/gm)
  ].map((match) => match[1] ?? match[2] ?? '');

  return targets.filter((target) => {
    if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) return false;
    let link: string, anchor: string;
    try {
      [link = '', anchor = ''] = target.split('#').map(decodeURIComponent);
    } catch {
      return true;
    }
    const resolved = !link
      ? file
      : link.startsWith('/')
        ? path.join(root, link)
        : path.resolve(path.dirname(file), link);
    if (!existsSync(resolved)) return true;
    if (!anchor || !resolved.endsWith('.md') || !statSync(resolved).isFile()) return false;
    return !anchors(readFileSync(resolved, 'utf8')).has(anchor.toLowerCase());
  });
}
