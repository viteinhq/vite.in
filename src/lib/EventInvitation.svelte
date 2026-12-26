<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { EventFacts } from './event-facts.ts';
  import type { EventNews } from './event-news.ts';
  import MapLinks from './MapLinks.svelte';
  import News from './News.svelte';
  import { m } from './paraglide/messages.js';
  import type { Locale } from './paraglide/runtime.js';
  import type { Picture } from './picture.ts';
  import Invitation from './ui/Invitation.svelte';
  import type { Design } from './ui/themes.ts';

  /**
   * An invitation as guests see it. Their page, the saved preview and the live preview all use this
   * component, so none of them can show something else.
   */
  interface Props {
    facts: EventFacts;
    design: Design;
    /** Without one, nothing stands in its place. */
    picture: Picture | undefined;
    /** The language of the invitation. A host may use the app in another one. */
    locale: Locale;
    level?: 1 | 2;
    /** Stands above everything else. A preview has none. */
    news?: EventNews;
    /** The address of the file for calendars. A preview has none. */
    calendar?: string;
    /** Guests can respond, or will be able to. */
    open?: boolean;
    /** The form for the response. In a preview, a note stands in its place. */
    children?: Snippet;
  }
  let {
    facts,
    design,
    picture,
    locale,
    level,
    news,
    calendar,
    open = true,
    children
  }: Props = $props();
</script>

<div lang={locale}>
  <Invitation
    {design}
    title={facts.title}
    when={facts.when}
    date={facts.date}
    zone={m.event_time_zone({ timeZone: facts.timeZone.replaceAll('_', ' ') }, { locale })}
    place={facts.location ?? undefined}
    address={facts.address ?? undefined}
    host={m.invitation_from({ host: facts.hostName }, { locale })}
    description={facts.description ?? undefined}
    highlight={facts.highlight ?? undefined}
    day={facts.day}
    initial={facts.initial}
    {picture}
    {level}
    calendar={calendar ? entry : undefined}
    links={facts.address ? links : undefined}
    news={news ? latest : undefined}
  >
    {#if open && facts.reply.length > 0}
      <p>{facts.reply.join(' ')}</p>
    {/if}
    {#if children}
      {@render children()}
    {:else}
      <p>{m.preview_reply({}, { locale })}</p>
    {/if}
    {#if facts.keptUntil}
      <p class="deletion">{m.response_deletion({ date: facts.keptUntil }, { locale })}</p>
    {/if}
  </Invitation>
</div>

{#snippet latest()}
  {#if news}<News {news} {locale} />{/if}
{/snippet}

{#snippet entry()}
  <!-- A file, so the browser has to load it. The caller resolves the address. -->
  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
  <a class="standalone" href={calendar} data-sveltekit-reload>
    {news?.kind === 'cancelled'
      ? m.calendar_add_cancelled({}, { locale })
      : m.calendar_add({}, { locale })}
  </a>
{/snippet}

{#snippet links()}
  {#if facts.address}<MapLinks address={facts.address} {locale} />{/if}
{/snippet}

<style>
  .deletion {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }
</style>
