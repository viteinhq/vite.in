<script lang="ts">
  import type { Snippet } from 'svelte';

  /** The content of a page that could not be shown. */
  interface Props {
    status: number;
    title: string;
    text: string;
    /** 1, except where the component is only shown as a sample. */
    level?: 1 | 2 | 3;
    /** Links that lead on. */
    children?: Snippet;
  }
  let { status, title, text, level = 1, children }: Props = $props();
</script>

<section>
  <p class="status" data-surface="brand"><span>{status}</span></p>
  <div class="text">
    <svelte:element this={`h${level}`} class="title">{title}</svelte:element>
    <p>{text}</p>
    {@render children?.()}
  </div>
</section>

<style>
  section {
    container-type: inline-size;
  }

  .status {
    padding: var(--space-6) var(--gutter);
    font-family: var(--font-display);
    font-size: clamp(var(--text-figure), 45cqi, 3 * var(--text-figure));
    font-stretch: var(--width-display);
    font-weight: var(--weight-display);
    letter-spacing: var(--tracking-display);
    line-height: 0.8;
  }

  .text {
    display: grid;
    justify-items: start;
    gap: var(--space-4);
    max-inline-size: var(--measure);
    padding: var(--space-6) var(--gutter);
  }

  .title {
    font-size: var(--text-2xl);
    font-stretch: var(--width-display);
    font-weight: var(--weight-display);
    letter-spacing: var(--tracking-display);
    line-height: 1;
    hyphens: auto;
  }
</style>
