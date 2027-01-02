<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import { BRAND_NAME, PROJECT_URL } from './brand.ts';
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
    /** Welcomes the people whom a personal link belongs to. Stands first. */
    greeting?: string;
    /**
     * Offers the event for the calendar. A preview has no address, because a draft has no file. It
     * shows the same text, which nobody can use there. Without this, nothing stands in its place.
     */
    calendar?: { href?: string };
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
    greeting,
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
    news={greeting ? welcome : news ? latest : undefined}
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
    {#if page.data.poweredBy}
      <!-- The project does not learn which page the visitor comes from. -->
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
      <a class="standalone project" href={PROJECT_URL} target="_blank" rel="noreferrer">
        {m.powered_by({ brand: BRAND_NAME }, { locale })}
      </a>
    {/if}
  </Invitation>
</div>

{#snippet welcome()}
  <p class="greeting">{greeting}</p>
  {@render latest()}
{/snippet}

{#snippet latest()}
  {#if news}<News {news} {locale} />{/if}
{/snippet}

{#snippet entry()}
  {@const label =
    news?.kind === 'cancelled'
      ? m.calendar_add_cancelled({}, { locale })
      : m.calendar_add({}, { locale })}
  {#if calendar?.href}
    <!-- A file, so the browser has to load it. The caller resolves the address. -->
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
    <a class="standalone" href={calendar.href} data-sveltekit-reload>{label}</a>
  {:else}
    <!-- Without an address, no key reaches it. -->
    <a class="standalone" role="link" aria-disabled="true">{label}</a>
  {/if}
{/snippet}

{#snippet links()}
  {#if facts.address}<MapLinks address={facts.address} {locale} />{/if}
{/snippet}

<style>
  .greeting {
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
  }

  .deletion {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }

  .project {
    justify-self: start;
    font-size: var(--text-sm);
    font-weight: var(--weight-body);
  }
</style>
