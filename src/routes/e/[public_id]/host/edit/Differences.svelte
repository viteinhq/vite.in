<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import type { EventDifference } from '#lib/server/event-differences.ts';
  import Notice from '#lib/ui/Notice.svelte';

  /** What is stored now beside what the host has entered. */
  interface Props {
    text: string;
    differences: EventDifference[];
  }
  let { text, differences }: Props = $props();
</script>

<Notice variant="error" focused>
  <p>{text}</p>
  {#if differences.length === 0}<p>{m.edit_same()}</p>{/if}
</Notice>
{#if differences.length > 0}
  <section>
    <h2>{m.edit_differences()}</h2>
    <dl>
      {#each differences as { label, stored, entered } (label)}
        <div class="row">
          <dt>{label}</dt>
          <dd>
            <span class="name">{m.edit_stored()}</span>
            <span class="value">{stored}</span>
          </dd>
          <dd>
            <span class="name">{m.edit_entered()}</span>
            <span class="value">{entered}</span>
          </dd>
        </div>
      {/each}
    </dl>
  </section>
{/if}

<style>
  section,
  dl {
    display: grid;
    gap: var(--space-3);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-5);
    padding-block-start: var(--space-3);
    border-block-start: var(--border) solid var(--color-line);
  }

  dt {
    flex: 0 0 100%;
    font-weight: var(--weight-strong);
  }

  dd {
    flex: 1 1 var(--column-row);
    display: grid;
    min-inline-size: 0;
    align-content: start;
  }

  .name {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }

  .value {
    white-space: pre-line;
  }
</style>
