import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'svelte/compiler';
import ts from 'typescript';

const ENV_NAME = /^[A-Z][A-Z0-9_]*$/;
const ENV_MODULE = /^\$(app\/env|env\/static)\/(private|public)$/;

function propertyName(node: ts.Node | undefined): string | undefined {
  if (node && ts.isComputedPropertyName(node)) {
    return ts.isStringLiteralLike(node.expression) ? node.expression.text : undefined;
  }
  return node && (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) ? node.text : undefined;
}

/** Removes what does not change the value: brackets, `as Type`, `satisfies Type` and `!`. */
function unwrap(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node)
    ? unwrap(node.expression)
    : node;
}

/** True for `env`, `process.env`, `process['env']` and aliases, but not for Vite's `import.meta.env`. */
function isEnvObject(expression: ts.Expression, aliases: Set<string>): boolean {
  const node = unwrap(expression);
  if (ts.isIdentifier(node)) return node.text === 'env' || aliases.has(node.text);
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text === 'env' && !ts.isMetaProperty(node.expression);
  }
  return (
    ts.isElementAccessExpression(node) &&
    propertyName(node.argumentExpression) === 'env' &&
    !ts.isMetaProperty(node.expression)
  );
}

/** Turns a Svelte file into plain TypeScript: both script blocks, then every expression in the markup. */
function svelteToTypeScript(source: string): string {
  const { module, instance, fragment } = parse(source, { modern: true });
  const text = (node: object) =>
    'start' in node && 'end' in node ? source.slice(Number(node.start), Number(node.end)) : '';
  const parts = [module, instance].map((script) => (script ? text(script.content) : ''));

  const visit = (node: unknown, key: string): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item, key);
    } else if (typeof node === 'object' && node !== null) {
      if ('type' in node && node.type === 'VariableDeclarator') parts.push(`const ${text(node)}`);
      else if ('type' in node && 'loc' in node) {
        // Only nodes of the embedded JavaScript have a `loc`.
        parts.push(key === 'parameters' ? `((${text(node)}) => 0)` : `(${text(node)})`);
      } else for (const [name, value] of Object.entries(node)) visit(value, name);
    }
  };
  visit(fragment, '');
  return parts.join('\n;');
}

/**
 * Finds the environment variables a TypeScript, JavaScript or Svelte file reads or declares.
 * `dynamic` lists reads whose name is computed and therefore cannot be checked.
 * Aliases such as `const e = process.env` are followed within the file, regardless of scope.
 */
export function findEnvVariables(source: string, file: string) {
  const code = file.endsWith('.svelte') ? svelteToTypeScript(source) : source;
  const names = new Set<string>();
  const dynamic = new Set<string>();
  const aliases = new Set<string>();
  const add = (name: string | undefined) => {
    if (name && ENV_NAME.test(name)) names.add(name);
  };

  /** Handles a name or pattern that receives the whole environment. */
  const bindEnv = (target: ts.BindingName): void => {
    if (ts.isIdentifier(target)) {
      aliases.add(target.text);
    } else if (ts.isObjectBindingPattern(target)) {
      for (const item of target.elements) {
        const key = item.propertyName ?? item.name;
        if (item.dotDotDotToken) bindEnv(item.name);
        else if (ts.isComputedPropertyName(key) && !propertyName(key)) dynamic.add(item.getText());
        else add(propertyName(key));
      }
    }
  };

  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && isEnvObject(node.expression, aliases)) {
      add(node.name.text);
    } else if (ts.isElementAccessExpression(node) && isEnvObject(node.expression, aliases)) {
      if (ts.isStringLiteralLike(node.argumentExpression)) add(node.argumentExpression.text);
      else dynamic.add(node.getText());
    } else if (
      (ts.isVariableDeclaration(node) || ts.isParameter(node)) &&
      node.initializer &&
      isEnvObject(node.initializer, aliases)
    ) {
      bindEnv(node.name);
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(node.left) &&
      isEnvObject(node.right, aliases)
    ) {
      bindEnv(node.left);
    } else if (ts.isBindingElement(node) && propertyName(node.propertyName) === 'env') {
      // const { env: e } = process
      bindEnv(node.name);
    } else if (ts.isImportSpecifier(node) && propertyName(node.propertyName) === 'env') {
      // import { env as e } from '$env/dynamic/private'
      bindEnv(node.name);
    } else if (
      ts.isImportDeclaration(node) &&
      ENV_MODULE.test(propertyName(node.moduleSpecifier) ?? '')
    ) {
      const bindings = node.importClause?.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) bindEnv(bindings.name);
      else if (bindings) {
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

  const tree = ts.createSourceFile('code.ts', code, ts.ScriptTarget.Latest, true);
  // An alias may be used above the line that defines it, or point to another alias.
  let known: number;
  do {
    known = aliases.size;
    visit(tree);
  } while (aliases.size > known);
  return { names: [...names], dynamic: [...dynamic] };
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
