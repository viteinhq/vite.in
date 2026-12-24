<script lang="ts">
  import type { Snippet } from 'svelte';

  /** The column of every page that is not an invitation. The first heading is its title. */
  interface Props {
    /** For content that needs more than one column of text. */
    wide?: boolean;
    children: Snippet;
  }
  let { wide = false, children }: Props = $props();
</script>

<main class={{ wide }}>{@render children()}</main>

<style>
  main {
    display: grid;
    gap: var(--space-5);
    max-inline-size: calc(var(--measure) + 2 * var(--gutter));
    margin-inline: auto;
    padding: var(--space-8) var(--gutter);
  }

  .wide {
    max-inline-size: calc(2 * var(--measure) + var(--space-12) + 2 * var(--gutter));
  }

  main > :global(h1) {
    min-inline-size: 0;
    font-size: var(--text-2xl);
    font-stretch: var(--width-display);
    font-weight: var(--weight-display);
    letter-spacing: var(--tracking-display);
    line-height: var(--leading-tight);
    hyphens: auto;
  }
</style>
