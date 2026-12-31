<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { DatePart } from '#lib/event-time.ts';
  import type { Picture as PictureData } from '#lib/picture.ts';
  import Figure from './Figure.svelte';
  import GardenHills from './GardenHills.svelte';
  import GardenSky from './GardenSky.svelte';
  import Picture from './Picture.svelte';
  import type { Design } from './themes.ts';

  /**
   * One layout for all templates. A template only sets variables in `tokens.css`, the markup is
   * always the same. So everybody who listens to it hears the same in the same order.
   */
  interface Props {
    design: Design;
    title: string;
    /** Date and time as finished text, one line each. */
    when: string[];
    /** The first line of `when` in pieces, so that a template can place them. */
    date?: DatePart[];
    /** The time zone, for guests who live in another one. */
    zone?: string;
    place?: string;
    /** Keeps its lines. */
    address?: string;
    /** Who invites. */
    host?: string;
    description?: string;
    /** A few characters that stand out. Without them, the template chooses one of the next two. */
    highlight?: string;
    day?: string;
    initial?: string;
    /** The host's own. */
    picture?: PictureData;
    /** 1, except where several invitations stand on one page. */
    level?: 1 | 2 | 3;
    /** A link below the date, such as the one to a file for calendars. */
    calendar?: Snippet;
    /** Links below the place, such as the one to a map. */
    links?: Snippet;
    /** What guests have to know first, such as that the event is cancelled. */
    news?: Snippet;
    /** The form for the reply. An example has none. */
    children?: Snippet;
  }
  let {
    design,
    title,
    when,
    date,
    zone,
    place,
    address,
    host,
    description,
    highlight,
    day,
    initial,
    picture,
    level = 1,
    calendar,
    links,
    news,
    children
  }: Props = $props();

  const longestWord = $derived(Math.max(...title.split(/[\s-]+/).map(({ length }) => length)));
  const size = $derived.by(() => {
    if (title.length > 40 || longestWord > 16) return 'long';
    return title.length > 24 || longestWord > 8 ? 'medium' : undefined;
  });

  const piece = (name: DatePart['part']) => date?.find(({ part }) => part === name)?.text;
</script>

<article data-theme={design.theme} data-variant={design.variant}>
  {#if news}
    <div class="news" data-surface="invite-form">
      <div class="column">{@render news()}</div>
    </div>
  {/if}
  <div class={['ground', { both: children }]} data-surface="invite-ground">
    <header data-surface="invite">
      <div class="scene">
        <div class="sky"><GardenSky /></div>
        <svelte:element this={`h${level}`} class={['title', size]}>
          {title}
        </svelte:element>
        <div class="stage"><Figure {highlight} {day} {initial} /></div>
        <div class="hills"><GardenHills /></div>
      </div>
      <div class="details">
        {#if picture}<Picture {picture} />{/if}
        <div class="facts">
          <div class="time">
            {#if date}
              <!-- The same text as in the first line below. -->
              <p class="when pieces">
                <span class="date">
                  <span class="weekday">
                    {piece('weekday')}<span class="comma">{piece('comma')}</span>
                  </span><span class="number">
                    {piece('day')}<span class="point">{piece('point')}</span>
                  </span><span class="month">{piece('month')}</span>
                </span>
                {#each when.slice(1) as line, index (index)}<span class="clock">{line}</span>{/each}
              </p>
            {:else}
              <p class="when">
                {#each when as line, index (index)}<span class="line">{line}</span>{/each}
              </p>
            {/if}
            {#if zone}<p class="zone">{zone}</p>{/if}
            {#if calendar}<div class="calendar">{@render calendar()}</div>{/if}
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
    container: invitation / inline-size;
  }

  .ground {
    display: flow-root;
  }

  header {
    position: relative;
    max-inline-size: var(--invite-head-width);
    margin-block: var(--invite-head-margin);
    margin-inline: auto;
    padding-block-end: var(--space-8);
    text-align: var(--invite-align);
  }

  /* The line along the edge of a card. */
  header::after {
    content: '';
    position: absolute;
    inset: var(--space-2);
    border: var(--invite-frame) solid;
    pointer-events: none;
  }

  /* The title and what stands out most. In the garden, sky and hills surround them. */
  .scene {
    position: relative;
    container: scene / inline-size;
    display: grid;
    grid-template-areas: var(--invite-scene-areas);
    grid-template-columns: var(--invite-scene-columns);
    align-items: center;
    padding-block: var(--invite-scene-top) var(--invite-scene-end);
    padding-inline: max(var(--gutter), calc((100% - var(--measure)) / 2));
    background: var(--invite-scene);
    color: var(--invite-on-scene);
  }

  .sky,
  .hills {
    position: absolute;
    inset-inline: 0;
    display: var(--invite-art);
  }

  .sky {
    z-index: 1; /* the lanterns hang in front of the moon */
    inset-block-start: 0;
    pointer-events: none;
    block-size: var(--garden-sky-height);
  }

  .hills {
    inset-block-end: 0;
    block-size: var(--invite-scene-end);
  }

  .sky > :global(svg),
  .hills > :global(svg) {
    inline-size: 100%;
    block-size: 100%;
  }

  .stage {
    grid-area: figure;
    position: relative;
    display: grid;
    min-inline-size: 0;
    padding-block: var(--space-4);
  }

  .title {
    grid-area: title;
    position: relative;
    min-inline-size: 0;
    font-family: var(--font-display);
    font-size: var(--invite-title);
    font-stretch: var(--width-display);
    font-style: var(--style-display);
    font-weight: var(--weight-display);
    letter-spacing: var(--tracking-display);
    line-height: var(--leading-tight);
    hyphens: auto;
    hyphenate-limit-chars: 10 4 4;
    text-wrap: balance;
  }

  /* Long words have to fit into one line. */
  .medium {
    font-size: var(--invite-title-medium);
  }

  .long {
    font-size: var(--text-title-long);
    line-height: var(--leading-title-long);
  }

  .details {
    display: grid;
    align-content: start;
    gap: var(--space-5);
    justify-items: var(--invite-align);
    padding-inline: max(var(--gutter), calc((100% - var(--measure)) / 2));
  }

  .details > * {
    min-inline-size: 0;
    max-inline-size: var(--invite-text-width);
  }

  .facts {
    display: grid;
    grid-template-columns: var(--invite-facts-columns);
    gap: var(--space-4) var(--space-5);
    inline-size: 100%;
    max-inline-size: none;
    padding-block-start: var(--invite-details-top);
    border-block-start: var(--invite-rule) solid;
  }

  .when {
    color: var(--invite-when);
    font-size: var(--invite-when-size);
    font-weight: var(--invite-when-weight);
    line-height: var(--leading-heading);
  }

  .line,
  .clock {
    display: block;
  }

  .pieces {
    display: var(--invite-when-display);
    grid-template-areas:
      'weekday number clock'
      'month month month';
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }

  .date {
    display: var(--invite-date-display);
  }

  .weekday {
    grid-area: weekday;
    display: var(--invite-weekday);
  }

  .clock {
    grid-area: clock;
  }

  .weekday,
  .clock {
    padding-block: var(--invite-cell-space);
    border-block: var(--invite-cell-line) solid;
    font-size: var(--invite-cell-size);
  }

  /* Invisible where the place of the pieces already separates them. Everybody else still reads it. */
  .comma {
    font-size: var(--invite-comma);
  }

  .point {
    font-size: var(--invite-point);
  }

  .number {
    grid-area: number;
    font-family: var(--invite-day-font);
    font-size: var(--invite-day-size);
    font-weight: var(--invite-day-weight);
    line-height: var(--invite-day-leading);
  }

  .month {
    grid-area: month;
    font-family: var(--invite-day-font);
    font-size: var(--invite-month-size);
    font-weight: var(--invite-day-weight);
  }

  .time {
    display: grid;
    align-content: start;
    gap: var(--space-1);
  }

  .calendar {
    justify-self: var(--invite-align);
  }

  .place {
    display: grid;
    align-content: start;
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

  .description {
    hyphens: auto;
  }

  .news {
    padding: var(--space-6) var(--gutter);
  }

  .form {
    position: relative; /* above the hills */
    max-inline-size: var(--invite-form-width);
    margin-block-end: var(--invite-form-margin);
    margin-inline: auto;
    padding: var(--space-8) var(--gutter);
    border-radius: var(--radius);
  }

  .column {
    display: grid;
    gap: var(--space-5);
    max-inline-size: var(--measure);
    margin-inline: auto;
  }

  /* On narrow screens the panel keeps a small distance to the edge. */
  /* A query cannot read a variable. This is `--measure` and a little more. */
  @container invitation (inline-size < 41rem) {
    header {
      margin-inline: var(--invite-head-margin);
    }

    .form {
      margin-inline: var(--invite-form-margin);
    }
  }

  /* Very narrow or with enlarged text, the pieces of a date stand below each other. */
  @container invitation (inline-size < 18rem) {
    .pieces {
      grid-template-areas: 'weekday' 'number' 'month' 'clock';
      grid-template-columns: minmax(0, 1fr);
    }
  }

  /* On wide screens, the invitation and the form stand beside each other. */
  @container invitation (inline-size >= 64rem) {
    /* Starts where the invitation below does. */
    .news {
      padding-inline: var(--invite-wide-news-side);
    }

    .news > .column {
      max-inline-size: none;
    }

    .both {
      display: grid;
      grid-template-columns: var(--invite-wide-columns);
      grid-template-rows: auto 1fr;
    }

    .both > header {
      display: grid;
      grid-template-columns: subgrid;
      grid-template-rows: subgrid;
      grid-column: var(--invite-wide-head);
      grid-row: 1 / 3;
      align-self: var(--invite-wide-head-align);
      max-inline-size: none;
      margin: var(--invite-wide-head-margin) 0;
      padding-block-end: var(--space-12);
    }

    .both .scene {
      grid-column: 1 / -1;
      grid-template-areas: var(--invite-wide-scene-areas);
      grid-template-columns: var(--invite-wide-scene-columns);
      column-gap: var(--space-12);
      padding-block: var(--invite-wide-scene-top) var(--invite-wide-scene-end);
      padding-inline: var(--invite-wide-side);
    }

    .both .title {
      font-size: var(--invite-wide-title);
    }

    .both .medium {
      font-size: var(--invite-wide-title-medium);
    }

    .both .long {
      font-size: var(--text-title-long);
    }

    .both .when {
      font-size: var(--invite-wide-when-size);
    }

    .both .hills {
      block-size: var(--invite-wide-scene-end);
    }

    .both .details {
      grid-column: var(--invite-wide-details);
      gap: var(--space-6);
      padding-inline: var(--invite-wide-details-side);
    }

    .both .stage {
      --invite-figure-size: var(--invite-wide-figure-size);
      --invite-figure-size-given: var(--invite-wide-figure-size-given);
      --invite-figure-room: var(--invite-wide-figure-room);
      --invite-figure-max: var(--invite-wide-figure-max);
    }

    .both > .form {
      grid-column: var(--invite-wide-form);
      grid-row: var(--invite-wide-form-rows);
      align-self: var(--invite-wide-form-align);
      inline-size: 100%;
      max-inline-size: none;
      margin: var(--invite-wide-form-margin) 0 var(--space-12);
      padding: var(--invite-wide-form-space);
    }
  }
</style>
