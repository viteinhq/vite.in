<script lang="ts">
  import { BRAND_NAME } from '#lib/brand.ts';
</script>

<svelte:head>
  <title>{BRAND_NAME}</title>
</svelte:head>

<main>
  <h1>{BRAND_NAME}</h1>
</main>

<style>
  main {
    max-inline-size: calc(var(--measure) + 2 * var(--gutter));
    margin-inline: auto;
    padding: var(--space-8) var(--gutter);
  }

  h1 {
    font-size: var(--text-2xl);
    font-stretch: var(--width-display);
    font-weight: var(--weight-display);
    letter-spacing: var(--tracking-display);
  }
</style>
