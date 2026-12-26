import { paraglideVitePlugin } from '@inlang/paraglide-js';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    sveltekit({
      compilerOptions: {
        // Runes everywhere except in third-party components.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes('node_modules') ? undefined : true
      },
      adapter: adapter(),
      // SvelteKit adds a new nonce to its own inline script for every answer.
      csp: {
        mode: 'nonce',
        directives: {
          'default-src': ['none'],
          'script-src': ['self'],
          'style-src': ['self'],
          // Allows exactly one style: with it, SvelteKit hides the text that tells screen readers
          // about a new page. The browser tests fail when an update of SvelteKit changes it.
          'style-src-attr': [
            'unsafe-hashes',
            'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo='
          ],
          'img-src': ['self'],
          'font-src': ['self'],
          'connect-src': ['self'],
          'form-action': ['self'],
          'base-uri': ['none'],
          'frame-ancestors': ['none']
        }
      }
    }),
    // Turns messages/*.json into functions. `pnpm check:sync` does the same for the type check.
    paraglideVitePlugin({ project: './project.inlang', outdir: './src/lib/paraglide' })
  ],
  // Small images and fonts stay files. As part of a style sheet, the policy above would block them.
  build: { assetsInlineLimit: 0 },
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            // The parts of a form are small, and a page needs most of them. As one file, they make
            // the first visit of an invitation lighter than with a request for each.
            codeSplitting: {
              groups: [
                {
                  // Every page needs this. On its own, so that only pages with a form load the parts.
                  name: 'framework',
                  priority: 1,
                  test: /node_modules\/(svelte|esm-env|@sveltejs\/kit\/src\/runtime\/(app\/env|client\/payload))|src\/lib\/paraglide\/runtime/
                },
                {
                  name: 'form',
                  test: /src\/lib\/ui\/(Button|Choice|Field|FieldError|More|Notice|Select|Stepper|TextArea|TextField|early-value)\b/
                }
              ]
            }
          }
        }
      }
    }
  },
  test: {
    expect: { requireAssertions: true },
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'node',
          include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'tests/*.test.ts'],
          // Vitest leaves out all others. The pictures for chats read their colours from this one.
          css: { include: [/\/tokens\.css/] }
        }
      },
      {
        extends: true,
        test: {
          name: 'security',
          environment: 'node',
          include: ['tests/security/**/*.test.ts'],
          testTimeout: 60_000
        }
      },
      {
        extends: true,
        test: {
          name: 'db',
          environment: 'node',
          include: ['tests/db/**/*.test.ts'],
          // Hundreds of statements, or guests who wait for each other, take a while on a busy
          // computer. The limit only ends a test that hangs.
          testTimeout: 60_000,
          // The first run may have to pull the Postgres image.
          hookTimeout: 180_000
        }
      },
      {
        extends: true,
        test: {
          name: 'image',
          environment: 'node',
          include: ['tests/image/**/*.test.ts'],
          testTimeout: 60_000,
          // One file after the other. They create and remove networks of Docker, and on Linux a
          // browser on the same computer then ends what it is loading: ERR_NETWORK_CHANGED.
          fileParallelism: false
        }
      }
    ]
  }
});
