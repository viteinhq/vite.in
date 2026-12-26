<script lang="ts">
  import type { Snippet } from 'svelte';

  /** The most important number of a view on the yellow of the brand. Use it once per view. */
  interface Props {
    figure: string | number;
    label: string;
    detail?: string;
    /** What limits the number. */
    note?: string;
    /** Less important numbers below the line. */
    others?: { figure: string | number; label: string; note?: string }[];
    children?: Snippet;
  }
  let { figure, label, detail, note, others = [], children }: Props = $props();
</script>

<div class="key-figure" data-surface="brand">
  <p class="main">
    <strong data-length={Math.min(String(figure).length, 5)}>{figure}</strong>
    <span>
      <span class="line">{label}</span>
      {#if detail}<span class="line">{detail}</span>{/if}
      {#if note}<span class="line note">{note}</span>{/if}
    </span>
  </p>
  {#if others.length > 0}
    <ul role="list">
      {#each others as other, index (index)}
        <li>
          <b>{other.figure}</b>
          {other.label}
          {#if other.note}<span class="line note">{other.note}</span>{/if}
        </li>
      {/each}
    </ul>
  {/if}
  {@render children?.()}
</div>

<style>
  .key-figure {
    /* The figure measures the room it has. */
    container-type: inline-size;
    display: grid;
    gap: var(--space-3);
    padding: var(--space-5);
  }

  .main {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
  }

  .main > span {
    flex: 1 1 var(--column-fact);
    min-inline-size: 0;
  }

  .line {
    display: block;
  }

  .note {
    font-weight: var(--weight-heading);
  }

  strong {
    --length: 1;
    font-family: var(--font-display);
    /* Always one line. */
    font-size: min(var(--text-figure), var(--text-digit) / var(--length));
    font-weight: var(--weight-display);
    white-space: nowrap;
    letter-spacing: var(--tracking-display);
    line-height: var(--leading-tight);
  }

  /* Attributes, because the Content-Security-Policy allows no `style` in the markup. */
  [data-length='2'] {
    --length: 2;
  }

  [data-length='3'] {
    --length: 3;
  }

  [data-length='4'] {
    --length: 4;
  }

  [data-length='5'] {
    --length: 5;
  }

  ul {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--column-number)), 1fr));
    gap: var(--space-1) var(--space-3);
    padding-block-start: var(--space-3);
    border-block-start: var(--border) solid var(--color-line);
  }

  b {
    font-weight: var(--weight-heading);
  }
</style>
