import { expect, test } from 'vitest';
import { findFixedColors } from './colors.ts';

const css = (declaration: string) => `a { ${declaration} }`;

test.each([
  ['color: #fff', '#fff'],
  ['border: 1px solid #11223344', '#11223344'],
  ['color: RED', 'RED'],
  ['background: rgb(1 2 3 / 50%)', 'rgb('],
  ['background: linear-gradient(oklch(50% 0 0), var(--color-bg))', 'oklch('],
  ['outline-color: color-mix(in srgb, white 20%, var(--color-bg))', 'white'],
  ['--own: hsl(0 0% 0%)', 'hsl('],
  ['color: var(--color-text, black)', 'black'],
  ['fill: color(display-p3 1 0 0)', 'color(']
])('finds the colour in "%s"', (declaration, color) => {
  expect(findFixedColors(css(declaration), 'a.css')).toEqual([{ line: 1, color }]);
});

test.each([
  'color: var(--color-red)',
  'color: transparent',
  'border-color: currentColor',
  'outline-color: Highlight',
  'color: color-mix(in srgb, var(--color-text) 40%, transparent)',
  "content: 'red #fff'",
  'background: url(red.png#fff)',
  'animation-name: tan',
  "font-family: 'Black Ops', sans-serif",
  '/* red */ margin: 0'
])('accepts "%s"', (declaration) => {
  expect(findFixedColors(css(declaration), 'a.css')).toEqual([]);
});

test('looks into nested rules and names the line', () => {
  const source = '@media print {\n  a {\n    b & {\n      color: navy;\n    }\n  }\n}';
  expect(findFixedColors(source, 'a.css')).toEqual([{ line: 4, color: 'navy' }]);
});

test.each([
  ['<style>\n  p { color: red }\n</style>', 2, 'red'],
  ['<svg>\n<path fill="red" /></svg>', 2, 'red'],
  ['<p style="color: red">1</p>', 1, 'red'],
  ['<p style:color="red">1</p>', 1, 'red'],
  ['<Button\n  --own="red" />', 2, 'red'],
  ['<Button --own={on ? "#fff" : "navy"} />', 1, '#fff', 'navy'],
  ['<meta name="theme-color" content="red" />', 1, 'red'],
  ['<p style:color={on ? "red" : "blue"}>1</p>', 1, 'red', 'blue'],
  ['<meta name="theme-color" content="#ffd60a" />', 1, '#ffd60a'],
  ['<script lang="ts">\n  const a: string = "#ffd60a";\n</script>', 2, '#ffd60a'],
  ['<script>const a = `rgb(${b})`</script>', 1, 'rgb(']
])('finds the colour in the component %s', (source, line, ...colors) => {
  expect(findFixedColors(source, 'A.svelte')).toEqual(colors.map((color) => ({ line, color })));
});

test.each([
  '<p id="red" class="tan">red</p>',
  '<Button --own="var(--color-red)" own="red" />',
  '<meta name="description" content="red" />',
  '<a href="#add">1</a>',
  '<script>import a from "#lib/red.ts"; const b = "red";</script>',
  '<svg><path fill="none" stroke="currentColor" /></svg>'
])('accepts the component %s', (source) => {
  expect(findFixedColors(source, 'A.svelte')).toEqual([]);
});

test('finds colours in TypeScript and in HTML', () => {
  expect(findFixedColors("\nconst a = '#ffd60a';", 'a.ts')).toEqual([
    { line: 2, color: '#ffd60a' }
  ]);
  expect(findFixedColors('<body style="color: red">', 'app.html')).toEqual([
    { line: 1, color: 'red' }
  ]);
});

test.each([
  ['<style>\n  body { color: red }\n</style>', 2, 'red'],
  ['<style media="print">a { color: #fff }</style>', 1, '#fff'],
  ['<style>a { color: red }</STYLE\n>', 1, 'red'],
  ['<meta name="theme-color"\n  content="red" />', 2, 'red'],
  ["<meta content='#ffd60a' name='theme-color'>", 1, '#ffd60a']
])('finds the colour in the page frame %s', (source, line, color) => {
  expect(findFixedColors(source, 'app.html')).toEqual([{ line, color }]);
});

test('accepts names that are no colours in the page frame', () => {
  const source = '<meta name="description" content="red"><style>a { color: var(--red) }</style>';
  expect(findFixedColors(source, 'app.html')).toEqual([]);
});

test.each([
  ['a.css', 'a{color:red}'],
  ['A.svelte', '<style>a{color:red}</style>'],
  ['app.html', '<style>a{color:red}</style>'],
  ['a.ts', "const a = '#f00';"]
])('finds the colour in %s behind a byte order mark', (file, source) => {
  const found = findFixedColors(source, file);
  expect(found).toHaveLength(1);
  expect(findFixedColors(`\uFEFF${source}`, file)).toEqual(found);
});
