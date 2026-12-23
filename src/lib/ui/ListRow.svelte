<script lang="ts">
  import type { Snippet } from 'svelte';

  /** One entry of `<ul role="list">`. */
  interface Props {
    title: string;
    detail?: string;
    status?: string;
    /** Links or buttons of this entry. */
    children?: Snippet;
  }
  let { title, detail, status, children }: Props = $props();
</script>

<li>
  <div class="text">
    <strong>{title}</strong>
    {#if detail}<span class="detail">{detail}</span>{/if}
  </div>
  {#if status}<span class="status">{status}</span>{/if}
  {@render children?.()}
</li>

<style>
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-4);
    padding-block: var(--space-3);
    border-block-end: var(--border) solid var(--color-line);
  }

  .text {
    display: grid;
    flex: 1 1 var(--column-row);
    min-inline-size: 0;
  }

  strong,
  .status {
    font-weight: var(--weight-strong);
  }

  strong {
    line-height: var(--leading-heading);
  }

  .detail {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
    /* A note keeps its lines. */
    white-space: pre-line;
  }
</style>
