<script lang="ts">
  import type { EventFacts } from '#lib/event-facts.ts';
  import MapLinks from '#lib/MapLinks.svelte';
  import { m } from '#lib/paraglide/messages.js';
  import { getLocale } from '#lib/paraglide/runtime.js';

  /** When and where the event takes place. */
  interface Props {
    facts: EventFacts;
  }
  let { facts }: Props = $props();
</script>

<dl>
  <div>
    <dt>{m.event_when()}</dt>
    {#each facts.when as line, index (index)}<dd>{line}</dd>{/each}
    <dd class="zone">{m.event_time_zone({ timeZone: facts.timeZone.replaceAll('_', ' ') })}</dd>
  </div>
  {#if facts.location || facts.address}
    <div>
      <dt>{m.event_where()}</dt>
      {#if facts.location}<dd>{facts.location}</dd>{/if}
      {#if facts.address}
        <dd class="address">{facts.address}</dd>
        <dd><MapLinks address={facts.address} locale={getLocale()} /></dd>
      {/if}
    </div>
  {/if}
</dl>

<style>
  dl {
    display: grid;
    gap: var(--space-3);
  }

  dt {
    font-weight: var(--weight-strong);
  }

  .zone {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }

  .address {
    white-space: pre-line;
  }
</style>
