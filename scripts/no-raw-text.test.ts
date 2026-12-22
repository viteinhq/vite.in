import { Linter } from 'eslint';
import svelte from 'eslint-plugin-svelte';
import { expect, test } from 'vitest';
import { noRawText } from './no-raw-text.ts';

const lint = (code: string) =>
  new Linter().verify(
    code,
    [
      ...svelte.configs.base,
      {
        files: ['**/*.svelte'],
        plugins: { local: { rules: { 'no-raw-text': noRawText } } },
        rules: { 'local/no-raw-text': 'error' }
      }
    ],
    'Test.svelte'
  );

test.each([
  '<p>Hello</p>',
  '<p>{name}, hello</p>',
  '<p>Gr&uuml;ezi</p>',
  '<svelte:head><title>Party</title></svelte:head>',
  '{#if open}Open{/if}',
  '{#each list as item}{item} and{/each}',
  '{#snippet row()}Row{/snippet}',
  "<p>{'Hello'}</p>",
  '<p>{`Hello ${name}`}</p>',
  "<p>{open ? 'Open' : 1}</p>",
  "<p>{name ?? 'Nobody'}</p>",
  "<p>{'Hello ' + name}</p>",
  "{@html 'Hello'}",
  '<img alt="Cake" src="/a.png" />',
  '<input placeholder={"Name"} />',
  '<button aria-label="Close {name}"></button>',
  '<Field label="Name" />',
  '<input type="submit" value="Send" />',
  '<meta name="description" content="Invitations" />'
])('reports %s', (code) => {
  expect(lint(code)).toMatchObject([{ ruleId: 'local/no-raw-text' }]);
});

test.each([
  '<h1>{BRAND_NAME}</h1>',
  '<p>{m.title()} · 1 / 2 – &nbsp;</p>',
  "<p>{m.title({ name: 'x' })}</p>",
  "<p>{kind === 'open' ? m.a() : m.b()}</p>",
  '<p class="big" id={"a"} style:color={"red"} data-x="yes">{1}</p>',
  '<input type="hidden" name="page" value="home" />',
  '<meta name="viewport" content="width=device-width" />',
  '<script>const kind = "open";</script>',
  '<style>p { color: red; }</style>',
  '<!-- Hello -->'
])('accepts %s', (code) => {
  expect(lint(code)).toEqual([]);
});
