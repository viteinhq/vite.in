import type { Rule } from 'eslint';

/** Attributes and component properties whose value people see or hear. */
const VISIBLE_ATTRIBUTES = new Set([
  'alt',
  'aria-braillelabel',
  'aria-brailleroledescription',
  'aria-description',
  'aria-label',
  'aria-placeholder',
  'aria-roledescription',
  'aria-valuetext',
  'label',
  'placeholder',
  'title'
]);

interface Node {
  type: string;
  parent?: Node;
  [key: string]: unknown;
}

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && 'type' in value;
const hasLetters = (value: unknown) => typeof value === 'string' && /\p{L}/u.test(value);

/** The parts of an expression that can become its result, so not the arguments of a call. */
const RESULTS: Record<string, string[]> = {
  ConditionalExpression: ['consequent', 'alternate'],
  LogicalExpression: ['left', 'right'],
  BinaryExpression: ['left', 'right'],
  SequenceExpression: ['expressions'],
  TemplateLiteral: ['quasis', 'expressions'],
  TSAsExpression: ['expression'],
  TSNonNullExpression: ['expression'],
  TSSatisfiesExpression: ['expression']
};

/** Finds the texts that an expression writes into the page. */
function findTexts(node: unknown): Node[] {
  if (Array.isArray(node)) return node.flatMap(findTexts);
  if (!isNode(node)) return [];
  if (node.type === 'Literal') return hasLetters(node.value) ? [node] : [];
  if (node.type === 'TemplateElement') {
    return hasLetters((node.value as { cooked?: string }).cooked) ? [node] : [];
  }
  // A comparison results in true or false, only a sum contains its parts.
  if (node.type === 'BinaryExpression' && node.operator !== '+') return [];
  return (RESULTS[node.type] ?? []).flatMap((key) => findTexts(node[key]));
}

/** `content` is visible in some meta tags only, `value` only on inputs that look like buttons. */
function isVisibleAttribute(attribute: Node): boolean {
  const name = String((attribute.key as Node).name);
  if (VISIBLE_ATTRIBUTES.has(name)) return true;
  const values = new Map(
    (attribute.parent?.attributes as Node[])
      .filter(({ type }) => type === 'SvelteAttribute')
      .map(({ key, value }) => [(key as Node).name, (value as Node[])[0]?.value] as const)
  );
  const element = attribute.parent?.parent?.name as Node | undefined;
  if (name === 'content') {
    return (
      element?.name === 'meta' &&
      /^(description|og:(title|description|image:alt)|twitter:(title|description))$/.test(
        String(values.get('name') ?? values.get('property'))
      )
    );
  }
  return (
    name === 'value' &&
    element?.name === 'input' &&
    ['submit', 'button', 'reset'].includes(String(values.get('type')))
  );
}

/** Reports visible text in the markup of a component. It belongs into messages/*.json. */
export const noRawText: Rule.RuleModule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { raw: 'Visible text belongs into messages/*.json, not into the markup.' }
  },
  create(context) {
    const report = (nodes: unknown[]) => {
      for (const node of nodes) context.report({ node: node as Rule.Node, messageId: 'raw' });
    };
    const isStyle = (node: Node) => node.parent?.type === 'SvelteStyleElement';

    // ESLint does not know the types of the Svelte nodes.
    return {
      SvelteText(node: Node) {
        if (hasLetters(node.value) && !isStyle(node)) report([node]);
      },
      SvelteMustacheTag(node: Node) {
        const { parent } = node;
        // Directives such as `style:color` contain no visible text.
        const visible =
          parent?.type === 'SvelteAttribute'
            ? isVisibleAttribute(parent)
            : !parent?.type.endsWith('Directive');
        if (visible) report(findTexts(node.expression));
      },
      SvelteLiteral(node: Node) {
        if (
          node.parent?.type === 'SvelteAttribute' &&
          hasLetters(node.value) &&
          isVisibleAttribute(node.parent)
        ) {
          report([node]);
        }
      }
    } as unknown as Rule.RuleListener;
  }
};
