import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'svelte/compiler';
import ts from 'typescript';

const ENV_NAME = /^[A-Z][A-Z0-9_]*$/;
const ENV_MODULE = /^\$(app\/env|env\/static)\/(private|public)$/;

/** `a ?? b` and `a || b` result in one of the two. */
const FALLBACK = new Set([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken]);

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

/** The environment itself, also as part of `process.env ?? {}` or `test ? {} : process.env`. */
function yieldsEnv(expression: ts.Expression, aliases: Set<string>): boolean {
  const node = unwrap(expression);
  if (ts.isBinaryExpression(node) && FALLBACK.has(node.operatorToken.kind)) {
    return yieldsEnv(node.left, aliases) || yieldsEnv(node.right, aliases);
  }
  if (ts.isConditionalExpression(node)) {
    return yieldsEnv(node.whenTrue, aliases) || yieldsEnv(node.whenFalse, aliases);
  }
  return isEnvObject(node, aliases);
}

/** True where an identifier stands for its value, not where it names something. */
function isValue(node: ts.Expression): boolean {
  if (!ts.isIdentifier(node)) return true;
  const { parent } = node;
  if (ts.isShorthandPropertyAssignment(parent)) return true;
  if (ts.isExportSpecifier(parent)) {
    return (parent.propertyName ?? parent.name) === node && !parent.parent.parent.moduleSpecifier;
  }
  if ('name' in parent && parent.name === node) return false;
  if ('propertyName' in parent && parent.propertyName === node) return false;
  return !ts.isTypeNode(parent) && !ts.isQualifiedName(parent) && !ts.isImportClause(parent);
}

const isExported = (node: ts.VariableDeclaration) =>
  ts.isVariableStatement(node.parent.parent) &&
  !!node.parent.parent.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword);

/**
 * True when the whole environment goes where its names can no longer be followed, such as into
 * a function. Under the name `env` it may go anywhere, because that name is always recognised.
 */
function leavesCheck(node: ts.Expression): boolean {
  let value: ts.Node = node;
  let { parent } = node;
  while (
    ts.isParenthesizedExpression(parent) ||
    ts.isAsExpression(parent) ||
    ts.isSatisfiesExpression(parent) ||
    ts.isNonNullExpression(parent) ||
    (ts.isBinaryExpression(parent) && FALLBACK.has(parent.operatorToken.kind)) ||
    (ts.isConditionalExpression(parent) && parent.condition !== value)
  ) {
    value = parent;
    parent = parent.parent;
  }
  if (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) {
    return parent.expression !== value;
  }
  // In `({ ...rest } = process.env)`, `rest` only receives a value.
  const { parent: list } = parent;
  if (
    ts.isObjectLiteralExpression(list) &&
    ts.isBinaryExpression(list.parent) &&
    list.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    list.parent.left === list
  ) {
    return false;
  }
  if (ts.isVariableDeclaration(parent)) {
    return isExported(parent) && !(ts.isIdentifier(parent.name) && parent.name.text === 'env');
  }
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    return (
      parent.right === value &&
      !ts.isIdentifier(parent.left) &&
      !ts.isObjectLiteralExpression(parent.left)
    );
  }
  if (ts.isPropertyAssignment(parent) || ts.isShorthandPropertyAssignment(parent)) {
    return propertyName(parent.name) !== 'env';
  }
  if (ts.isExportSpecifier(parent)) return parent.name.text !== 'env';
  return !(
    ts.isParameter(parent) ||
    ts.isBindingElement(parent) ||
    ts.isExpressionStatement(parent) ||
    // Only asks whether the environment exists.
    ts.isTypeOfExpression(parent) ||
    ts.isIfStatement(parent) ||
    ts.isConditionalExpression(parent) ||
    ts.isPrefixUnaryExpression(parent)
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
 * `dynamic` lists what cannot be checked: computed names and an environment that is passed on.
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

  /** Handles `({ ORIGIN: origin, ...rest } = process.env)`. */
  const assignEnv = (target: ts.ObjectLiteralExpression): void => {
    for (const item of target.properties) {
      if (ts.isSpreadAssignment(item)) {
        if (ts.isIdentifier(item.expression)) aliases.add(item.expression.text);
      } else if (propertyName(item.name)) add(propertyName(item.name));
      else dynamic.add(item.getText());
    }
  };

  const visit = (node: ts.Node): void => {
    if (
      ts.isExpression(node) &&
      isValue(node) &&
      isEnvObject(node, aliases) &&
      unwrap(node) === node &&
      leavesCheck(node)
    ) {
      dynamic.add(node.getText());
    }
    if (ts.isPropertyAccessExpression(node) && yieldsEnv(node.expression, aliases)) {
      add(node.name.text);
    } else if (ts.isElementAccessExpression(node) && yieldsEnv(node.expression, aliases)) {
      if (ts.isStringLiteralLike(node.argumentExpression)) add(node.argumentExpression.text);
      else dynamic.add(node.getText());
    } else if (
      (ts.isVariableDeclaration(node) || ts.isParameter(node)) &&
      node.initializer &&
      yieldsEnv(node.initializer, aliases)
    ) {
      bindEnv(node.name);
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      yieldsEnv(node.right, aliases)
    ) {
      if (ts.isIdentifier(node.left)) bindEnv(node.left);
      else if (ts.isObjectLiteralExpression(node.left)) assignEnv(node.left);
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
      ts.isExportDeclaration(node) &&
      ENV_MODULE.test(propertyName(node.moduleSpecifier) ?? '')
    ) {
      if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const item of node.exportClause.elements) {
          add(propertyName(item.propertyName ?? item.name));
        }
      } else dynamic.add(node.getText());
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      ENV_MODULE.test(propertyName(node.arguments[0]) ?? '')
    ) {
      dynamic.add(node.getText());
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
