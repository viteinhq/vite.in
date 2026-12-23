import { parse, parseCss } from 'svelte/compiler';
import ts from 'typescript';

export interface FixedColor {
  line: number;
  color: string;
}

/** The names of CSS. `transparent`, `currentColor` and the colours of the system are no fixed values. */
const NAMES = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet
  brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue
  darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange
  darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise
  darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia
  gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo
  ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
  lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue
  lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon
  mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue
  mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin
  navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
  paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red
  rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue
  slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white
  whitesmoke yellow yellowgreen`.split(/\s+/)
);

const CODE =
  /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})(?![\w-])|\b(?:rgb|hsl)a?\(|(?<![\w-])(?:hwb|lab|lch|oklab|oklch|color)\(/gi;
const WORD = /(?<![\w#-])[a-z]+(?![\w(-])/gi;

/** Properties whose value may be a name that somebody chose. */
const NAMED =
  /^(animation|container|content|counter|font|grid|quotes|transition|view-transition|will-change)/;

/** Attributes that contain a colour. */
const COLOR_ATTRIBUTE = /^(fill|stroke|color|bgcolor|stop-color|flood-color|lighting-color)$/i;

type Hit = [offset: number, color: string];

const codes = (text: string, start: number): Hit[] =>
  [...text.matchAll(CODE)].map((match) => [start + match.index, match[0]]);
const names = (text: string, start: number): Hit[] =>
  [...text.matchAll(WORD)]
    .filter(([word]) => NAMES.has(word.toLowerCase()))
    .map((match) => [start + match.index, match[0]]);

/** Blanks out comments, texts and addresses, so that all positions stay the same. */
const withoutTexts = (value: string) =>
  value.replace(/\/\*[\s\S]*?\*\/|"[^"]*"|'[^']*'|url\([^)]*\)/gi, (text) =>
    ' '.repeat(text.length)
  );

function inValue(property: string, value: string, start: number): Hit[] {
  const text = withoutTexts(value);
  return [...codes(text, start), ...(NAMED.test(property) ? [] : names(text, start))];
}

/** Splits the value of a `style` attribute. */
const inStyle = (style: string, start: number): Hit[] =>
  [...withoutTexts(style).matchAll(/([\w-]+)\s*:([^;]*)/g)].flatMap((match) =>
    inValue(match[1] ?? '', match[2] ?? '', start + match.index + match[0].indexOf(':') + 1)
  );

interface Node {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}
const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && 'type' in value;

/** Walks through the tree of the Svelte compiler. `find` returns undefined to look deeper. */
function walk(node: unknown, find: (node: Node) => Hit[] | undefined): Hit[] {
  if (Array.isArray(node)) return node.flatMap((item) => walk(item, find));
  if (typeof node !== 'object' || node === null) return [];
  return (
    (isNode(node) ? find(node) : undefined) ??
    Object.entries(node).flatMap(([key, value]) => (key === 'metadata' ? [] : walk(value, find)))
  );
}

const inCss = (tree: unknown, source: string): Hit[] =>
  walk(tree, (node) => {
    if (node.type !== 'Declaration') return;
    const text = source.slice(node.start, node.end);
    const colon = text.indexOf(':') + 1;
    return inValue(String(node.property), text.slice(colon), node.start + colon);
  });

/** Texts in code count when they contain a colour code. A name could be any word. */
function inCode(source: string): Hit[] {
  const hits: Hit[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node)
    ) {
      hits.push(...codes(node.getText(), node.getStart()));
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('code.ts', source, ts.ScriptTarget.Latest, true));
  return hits;
}

/** The literal parts of an attribute, whether `a="b"` or `a={c ? 'b' : 'd'}`. */
const literals = (value: unknown, source: string): [string, number][] => {
  const found: [string, number][] = [];
  walk(value, (node) => {
    if (['Text', 'Literal', 'TemplateElement'].includes(node.type)) {
      found.push([source.slice(node.start, node.end).replace(/['"`]/g, ' '), node.start]);
    }
    return undefined;
  });
  return found;
};

function inSvelte(source: string): Hit[] {
  const { css, instance, module, fragment } = parse(source, { modern: true });
  const scripts = [instance, module].flatMap((script) => {
    if (!script) return [];
    const { start, end } = script.content as unknown as Node;
    return inCode(source.slice(start, end)).map(([offset, color]): Hit => [offset + start, color]);
  });
  const themeColors = walk(fragment, (node) => {
    if (node.type !== 'RegularElement' || node.name !== 'meta') return;
    const attributes = (node.attributes as Node[]).map(
      (attribute) => [attribute.name, literals(attribute.value, source)] as const
    );
    const isThemeColor = attributes.some(
      ([name, values]) => name === 'name' && values.some(([text]) => THEME_COLOR.test(text.trim()))
    );
    return attributes
      .filter(([name]) => isThemeColor && name === 'content')
      .flatMap(([, values]) => values.flatMap(([text, start]) => names(text, start)));
  });
  const markup = walk(fragment, (node) => {
    if (node.type === 'Text') return [];
    if (node.type === 'Literal' || node.type === 'TemplateElement') {
      return codes(source.slice(node.start, node.end), node.start);
    }
    if (node.type !== 'Attribute' && node.type !== 'StyleDirective') return;
    const name = String(node.name);
    return literals(node.value, source).flatMap(([text, start]) => {
      if (node.type === 'StyleDirective') return inValue(name, text, start);
      if (name === 'style') return inStyle(text, start);
      if (name.startsWith('--')) return inValue(name, text, start);
      if (name === 'href') return [];
      return [...codes(text, start), ...(COLOR_ATTRIBUTE.test(name) ? names(text, start) : [])];
    });
  });
  return [...inCss(css, source), ...scripts, ...themeColors, ...markup];
}

/** The value of `content` is a colour in this meta element only. */
const THEME_COLOR = /^theme-color$/i;

/** Only `src/app.html`, which is not a complete document before SvelteKit fills it. */
function inHtml(source: string): Hit[] {
  const styles = [...source.matchAll(/(<style\b[^>]*>)([\s\S]*?)<\/style\b[^>]*>/gi)].flatMap(
    (match) => {
      const [, tag = '', css = ''] = match;
      const start = match.index + tag.length;
      return inCss(parseCss(css), css).map(([offset, color]): Hit => [offset + start, color]);
    }
  );
  const themeColors = [...source.matchAll(/<meta\b[^>]*>/gi)]
    .filter(([tag]) => /\bname\s*=\s*["']?theme-color\b/i.test(tag))
    .flatMap((match) => {
      const content = /\bcontent\s*=\s*("[^"]*"|'[^']*')/i.exec(match[0]);
      if (!content?.[1]) return [];
      const start = match.index + content.index + content[0].length - content[1].length;
      return names(content[1], start);
    });
  return [...styles, ...themeColors, ...inHtmlAttributes(source)];
}

const inHtmlAttributes = (source: string): Hit[] =>
  [...source.matchAll(/([\w-]+)\s*=\s*("[^"]*"|'[^']*')/g)].flatMap((match) => {
    const [whole, name = '', quoted = ''] = match;
    const text = quoted.slice(1, -1);
    const start = match.index + whole.length - quoted.length + 1;
    if (name === 'style') return inStyle(text, start);
    if (name === 'href') return [];
    return [...codes(text, start), ...(COLOR_ATTRIBUTE.test(name) ? names(text, start) : [])];
  });

/**
 * Finds colours that are written into a file instead of coming from `tokens.css`. It does not see
 * colour names in scripts, spread attributes, styles put together from parts, SVG data addresses
 * and escapes in CSS, nor in HTML a style element without an end or attributes without quotes.
 */
export function findFixedColors(content: string, file: string): FixedColor[] {
  // The parsers count their positions without a byte order mark.
  const source = content.replace(/^\uFEFF/, '');
  const hits = file.endsWith('.css')
    ? inCss(parseCss(source), source)
    : file.endsWith('.svelte')
      ? inSvelte(source)
      : file.endsWith('.html')
        ? inHtml(source)
        : inCode(source);
  return hits
    .sort(([a], [b]) => a - b)
    .map(([offset, color]) => ({ line: source.slice(0, offset).split('\n').length, color }));
}
