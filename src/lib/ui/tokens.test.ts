import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse, parseCss, type AST } from 'svelte/compiler';
import { describe, expect, test } from 'vitest';
import { THEMES, VARIANTS, type Theme, type Variant } from './themes.ts';

type Values = Map<string, string>;
const css = readFileSync(path.join(import.meta.dirname, 'tokens.css'), 'utf8');

/** All custom properties, by media query and selector. */
const blocks = new Map<string, Values>();
function collect(nodes: AST.CSS.Node[], media = '') {
  for (const node of nodes) {
    if (node.type === 'Atrule') collect(node.block?.children ?? [], node.prelude);
    if (node.type !== 'Rule') continue;
    const values: Values = new Map();
    for (const child of node.block.children) {
      if (child.type === 'Declaration') values.set(child.property, child.value);
    }
    blocks.set(`${media}|${css.slice(node.prelude.start, node.prelude.end)}`, values);
  }
}
collect(parseCss(css).children);

const block = (selector: string, media = ''): Values => {
  const found = blocks.get(`${media}|${selector}`);
  if (!found) throw new Error(`tokens.css has no rule for ${selector}`);
  return found;
};

function resolve(value: string, values: Values): string {
  return value.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
    const next = values.get(name);
    if (next === undefined) throw new Error(`${name} is not defined`);
    return resolve(next, values);
  });
}

/** What an element inherits: like a browser, each layer is computed before the next one reads it. */
function compute(layers: Values[]): Values {
  let inherited: Values = new Map();
  for (const layer of layers) {
    const own = new Map([...inherited, ...layer]);
    inherited = new Map([...own].map(([name, value]) => [name, resolve(value, own)]));
  }
  return inherited;
}

function luminance(color: string): number {
  if (!/^#[\da-f]{6}$/.test(color)) throw new Error(`"${color}" is not a colour like #112233`);
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => {
    const channel = parseInt(color.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [light = 0, dark = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const light = block(':root');
const dark = new Map([...light, ...block(':root', '(prefers-color-scheme: dark)')]);
const MODES = { light, dark };

/** The rules of a design, the more specific one last. */
const design = (theme: Theme, variant: Variant): Values[] => [
  block(`[data-theme='${theme}']`),
  ...(variant === 1 ? [] : [block(`[data-theme='${theme}'][data-variant='${variant}']`)])
];
const DESIGNS = THEMES.flatMap((theme) => VARIANTS.map((variant) => ({ theme, variant })));

/** Every place a component can stand in, with the values that apply there. */
const places: [string, Values][] = Object.entries(MODES).flatMap(([mode, root]) => [
  [mode, compute([root])] as [string, Values],
  [`${mode}, brand`, compute([root, block("[data-surface='brand']")])] as [string, Values],
  ...DESIGNS.flatMap(({ theme, variant }) =>
    ['invite', 'invite-form', 'invite-ground'].map((surface): [string, Values] => [
      `${mode}, ${theme} ${variant}, ${surface}`,
      compute([
        root,
        new Map(design(theme, variant).flatMap((values) => [...values])),
        block(`[data-surface='${surface}']`)
      ])
    ])
  )
]);

const TEXT = 4.5;
const SHAPE = 3;
const PAIRS: [string, string, number][] = [
  ['text', 'bg', TEXT],
  ['text-muted', 'bg', TEXT],
  ['action', 'bg', TEXT],
  ['danger', 'bg', TEXT],
  ['success', 'bg', TEXT],
  ['field-text', 'field-bg', TEXT],
  ['field-muted', 'field-bg', TEXT],
  ['on-action', 'action', TEXT],
  ['on-action', 'action-hover', TEXT],
  ['on-selected', 'selected', TEXT],
  ['on-danger', 'danger', TEXT],
  ['on-brand', 'brand', TEXT],
  ['focus', 'bg', SHAPE],
  ['focus-on-brand', 'brand', SHAPE],
  ['field-border', 'bg', SHAPE],
  ['action-hover', 'bg', SHAPE],
  ['selected', 'bg', SHAPE]
];

describe.each(places)('%s', (_, values) => {
  test.each(PAIRS)('%s on %s reaches %d to 1', (foreground, background, minimum) => {
    const [a = '', b = ''] = [foreground, background].map((name) => values.get(`--color-${name}`));
    expect(contrast(a, b), `${a} on ${b}`).toBeGreaterThanOrEqual(minimum);
  });
});

test('all nine designs are measured', () => {
  expect(new Set(DESIGNS.map(({ theme, variant }) => `${theme} ${variant}`)).size).toBe(9);
  const measured = places
    .filter(([name]) => name.startsWith('light, '))
    .map(([, values]) => values);
  const looks = measured.map((values) => values.get('--invite-form-bg')).filter(Boolean);
  expect(new Set(looks).size).toBe(9);
});

test.each(DESIGNS)(
  'the colours that only invitations use stand out in $theme $variant',
  ({ theme, variant }) => {
    const values = compute([light, new Map(design(theme, variant).flatMap((rule) => [...rule]))]);
    for (const [name, background] of [
      ['accent', 'bg'],
      ['when', 'bg'],
      // The title on its sky, and the highlight on the moon, in the monogram or on the poster.
      ['on-scene', 'scene'],
      ['on-disc', 'disc']
    ]) {
      const [a = '', b = ''] = [name, background].map((it) => values.get(`--invite-${it}`));
      expect(contrast(a, b), `${name}: ${a} on ${b}`).toBeGreaterThanOrEqual(TEXT);
    }
  }
);

test('every set of colours is complete, and contains nothing but colours', () => {
  const isColor = (value: string) => value.startsWith('#');
  for (const { theme, variant } of DESIGNS) {
    const [first = new Map<string, string>(), own] = design(theme, variant);
    const colors = [...first].filter(([, value]) => isColor(value)).map(([name]) => name);
    expect(colors.length).toBeGreaterThan(20);
    if (!own) continue;
    expect([...own.keys()].sort()).toEqual(colors.sort());
    expect([...own.values()].every(isColor)).toBe(true);
  }
  const gardens = VARIANTS.map((variant) =>
    block(`[data-variant='${variant}'] [data-art='garden']`)
  );
  for (const garden of gardens) {
    expect([...garden.keys()].sort()).toEqual([...(gardens[0]?.keys() ?? [])].sort());
  }
});

test('contrast is calculated as WCAG defines it', () => {
  expect(contrast('#ffffff', '#000000')).toBeCloseTo(21);
  expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
});

const colorsOf = (values: Values) =>
  [...values.keys()].filter((name) => name.startsWith('--color-'));

test('every colour is part of a pair', () => {
  const paired = new Set(PAIRS.flat().map((name) => `--color-${name}`));
  // Lines between rows are decoration, they carry no information.
  expect(colorsOf(light).filter((name) => !paired.has(name))).toEqual(['--color-line']);
});

test('all templates define the same names', () => {
  const [first = [], ...others] = THEMES.map((theme) =>
    [...block(`[data-theme='${theme}']`).keys()].sort()
  );
  expect(first).toContain('--invite-bg');
  for (const names of others) expect(names).toEqual(first);
});

test('dark mode does not change an invitation', () => {
  // The brand and its two companions are the same in both modes.
  const constant = ['--color-brand', '--color-on-brand', '--color-focus-on-brand'];
  const changing = colorsOf(light).filter((name) => !constant.includes(name));
  for (const name of constant) expect(dark.get(name)).toBe(light.get(name));
  for (const surface of ['brand', 'invite', 'invite-form', 'invite-ground']) {
    expect(colorsOf(block(`[data-surface='${surface}']`)).sort()).toEqual(changing.sort());
  }
});

test('without motion, transitions take no time', () => {
  expect(block(':root', '(prefers-reduced-motion: reduce)').get('--duration')).toBe('0ms');
});

test('components take their measures from tokens.css', () => {
  const files = globSync('*.svelte', { cwd: import.meta.dirname });
  expect(files.length).toBeGreaterThan(10);
  const fixed = files.flatMap((file) => {
    const source = readFileSync(path.join(import.meta.dirname, file), 'utf8');
    const { css: style } = parse(source, { modern: true });
    const found: string[] = [];
    const visit = (nodes: AST.CSS.Node[]) => {
      for (const node of nodes) {
        if ((node.type === 'Atrule' || node.type === 'Rule') && node.block) {
          visit(node.block.children);
        } else if (
          node.type === 'Declaration' &&
          (/\d(rem|em|px|cq\w+)\b/.test(node.value) ||
            (node.property === 'line-height' && /^[\d.]+$/.test(node.value)))
        ) {
          found.push(`${file}: ${node.property}: ${node.value}`);
        }
      }
    };
    visit(style?.children ?? []);
    return found;
  });
  expect(fixed).toEqual([]);
});
