<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import type { EventFacts } from '#lib/server/event-facts.ts';

  /** When and where the event takes place. */
  interface Props {
    facts: EventFacts;
  }
  let { facts }: Props = $props();
  const when = $derived.by(() => {
    const { start, end } = facts;
    if (!end) return m.event_start(start);
    return start.date === end.date
      ? m.event_same_day({ date: start.date, start: start.time, end: end.time })
      : m.event_several_days({
          startDate: start.date,
          start: start.time,
          endDate: end.date,
          end: end.time
        });
  });
</script>

<dl>
  <div>
    <dt>{m.event_when()}</dt>
    <dd>{when}</dd>
    <dd class="zone">{m.event_time_zone({ timeZone: facts.timeZone.replaceAll('_', ' ') })}</dd>
  </div>
  {#if facts.location}
    <div>
      <dt>{m.event_where()}</dt>
      <dd>{facts.location}</dd>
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
</style>
