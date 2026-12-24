<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { Theme } from './themes.ts';

  /**
   * The simple layout for all templates. A template only sets variables in `tokens.css`,
   * the markup is always the same.
   */
  interface Props {
    theme: Theme;
    title: string;
    /** Date and time as finished text, one line each. */
    when: string[];
    /** The time zone, for guests who live in another one. */
    zone?: string;
    place?: string;
    /** Keeps its lines. */
    address?: string;
    /** Who invites. */
    host?: string;
    description?: string;
    /** 1, except where several invitations stand on one page. */
    level?: 1 | 2 | 3;
    /** Links below the place, such as the one to a map. */
    links?: Snippet;
    /** The form for the reply. An example has none. */
    children?: Snippet;
  }
  let {
    theme,
    title,
    when,
    zone,
    place,
    address,
    host,
    description,
    level = 1,
    links,
    children
  }: Props = $props();
</script>

<article data-theme={theme}>
  <div class="ground" data-surface="invite-ground">
    <header data-surface="invite">
      <div class="column">
        <svelte:element this={`h${level}`} class={['title', { long: title.length > 40 }]}>
          {title}
        </svelte:element>
        <div class="facts">
          <div class="time">
            <p class="when">
              {#each when as line, index (index)}<span>{line}</span>{/each}
            </p>
            {#if zone}<p class="zone">{zone}</p>{/if}
          </div>
          {#if place || address || links}
            <div class="place">
              {#if place}<p>{place}</p>{/if}
              {#if address}<p class="address">{address}</p>{/if}
              {@render links?.()}
            </div>
          {/if}
        </div>
        {#if host}<p class="host">{host}</p>{/if}
        {#if description}<p class="description">{description}</p>{/if}
      </div>
    </header>
    {#if children}
      <div class="form" data-surface="invite-form">
        <div class="column">{@render children()}</div>
      </div>
    {/if}
  </div>
</article>

<style>
  article {
    container-type: inline-size;
  }

  .ground {
    display: flow-root;
  }

  header {
    max-inline-size: var(--invite-head-width);
    margin-block: var(--invite-head-margin);
    margin-inline: auto;
    padding: var(--space-6) var(--gutter);
    outline: var(--invite-frame) solid;
    outline-offset: calc(-1 * var(--space-2));
    text-align: var(--invite-align);
  }

  .column {
    display: grid;
    gap: var(--space-5);
    max-inline-size: var(--measure);
    margin-inline: auto;
  }

  .title {
    min-inline-size: 0;
    font-family: var(--font-display);
    font-size: var(--text-title);
    font-stretch: var(--width-display);
    font-style: var(--style-display);
    font-weight: var(--weight-display);
    letter-spacing: var(--tracking-display);
    line-height: var(--leading-tight);
    hyphens: auto;
    text-wrap: balance;
  }

  .long {
    font-size: var(--text-title-long);
    line-height: var(--leading-title-long);
  }

  .facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--column-fact)), 1fr));
    gap: var(--space-3) var(--space-5);
    padding-block-start: var(--space-4);
    border-block-start: var(--invite-rule) solid;
  }

  .when {
    color: var(--invite-when);
    font-size: var(--text-lg);
    font-weight: var(--weight-heading);
    line-height: var(--leading-heading);
  }

  .when span {
    display: block;
  }

  .time {
    display: grid;
    align-content: start;
    gap: var(--space-1);
  }

  .place {
    display: grid;
    gap: var(--space-2);
    justify-items: var(--invite-align);
    hyphens: auto;
  }

  .zone {
    font-size: var(--text-sm);
  }

  .host {
    font-weight: var(--weight-strong);
  }

  .address,
  .description {
    white-space: pre-line;
  }

  .form {
    max-inline-size: var(--invite-form-width);
    margin-block-end: var(--invite-form-margin);
    margin-inline: auto;
    padding: var(--space-8) var(--gutter);
    border-radius: var(--radius);
  }

  /* On narrow screens the panel keeps a small distance to the edge. */
  /* A query cannot read a variable. This is `--measure` and a little more. */
  @container (inline-size < 41rem) {
    header {
      margin-inline: var(--invite-head-margin);
    }

    .form {
      margin-inline: var(--invite-form-margin);
    }
  }
</style>
