<script lang="ts">
  import type { EventNews } from './event-news.ts';
  import { m } from './paraglide/messages.js';
  import type { Locale } from './paraglide/runtime.js';

  /** That an event is cancelled, or what has changed about it. */
  interface Props {
    news: EventNews;
    locale: Locale;
  }
  let { news, locale }: Props = $props();
  const labels = {
    when: m.news_when,
    zone: m.news_zone,
    place: m.news_place,
    address: m.news_address
  };
</script>

{#if news.kind === 'cancelled'}
  <p class="cancelled">{m.news_cancelled({}, { locale })}</p>
  {#if news.message}<p class="message">{news.message}</p>{/if}
{:else}
  <p class="changed">{m.news_changed({ date: news.at }, { locale })}</p>
  <dl>
    {#each news.differences as { what, before, now } (what)}
      <div>
        <dt>{labels[what]({}, { locale })}</dt>
        {#each [{ name: m.news_before({}, { locale }), lines: before }, { name: m.news_now({}, { locale }), lines: now }] as { name, lines }, index (index)}
          <dd class={{ now: index === 1 }}>
            <span class="name">{name}</span>
            <span class="value">{lines.join('\n') || m.news_nothing({}, { locale })}</span>
          </dd>
        {/each}
      </div>
    {/each}
  </dl>
{/if}

<style>
  .cancelled {
    font-family: var(--font-display);
    font-size: var(--invite-title-medium);
    font-stretch: var(--width-display);
    font-style: var(--style-display);
    font-weight: var(--weight-display);
    letter-spacing: var(--tracking-display);
    line-height: var(--leading-tight);
  }

  .message,
  .value {
    white-space: pre-line;
  }

  .changed,
  dt {
    font-weight: var(--weight-strong);
  }

  .changed {
    font-size: var(--text-lg);
  }

  dl,
  dl > div {
    display: grid;
    align-content: start;
    gap: var(--space-1);
  }

  dl {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(2 * var(--column-row))), 1fr));
    gap: var(--space-3) var(--space-8);
  }

  dd {
    display: grid;
    grid-template-columns: var(--column-news) minmax(0, 1fr);
    gap: var(--space-2);
  }

  .now .value {
    font-weight: var(--weight-strong);
  }

  .name {
    color: var(--color-text-muted);
  }
</style>
