<script lang="ts">
  import type { PrintCard } from '#lib/server/print-card.ts';
  import { m } from '#lib/paraglide/messages.js';
  import GardenSky from '#lib/ui/GardenSky.svelte';

  /**
   * One card of 105 by 148 millimetres. Everything on it is dark on white. The colours of the
   * template only appear as lines and shapes, so that it stays readable in black and white, and
   * when the browser prints no backgrounds.
   */
  interface Props {
    card: PrintCard;
    /** 1 for the only card of a page. */
    level: 1 | 2;
  }
  let { card, level }: Props = $props();
  const { theme, variant } = $derived(card.design);
</script>

<article
  class={['card', theme, `size-${card.size}`]}
  data-theme={theme}
  data-variant={variant}
  lang={card.locale}
>
  <div class="sky"><GardenSky /></div>
  <div class="texts">
    <svelte:element this={`h${level}`} class="title">{card.title}</svelte:element>
    <p class="when">
      {#each card.when as line (line)}<span>{line}</span>{/each}
    </p>
    {#if card.place}<p class="place">{card.place}</p>{/if}
    {#if card.address}<p class="address">{card.address}</p>{/if}
    <p>{card.host}</p>
    {#if card.deadline}<p>{card.deadline}</p>{/if}
  </div>
  <div class="reply">
    <svg class="code" viewBox="0 0 {card.code.size} {card.code.size}" aria-hidden="true">
      <path d={card.code.path} shape-rendering="crispEdges" />
    </svg>
    <div>
      <p>{(card.canReply ? m.print_scan : m.print_scan_view)({}, { locale: card.locale })}</p>
      <p class="address-of-invitation">{card.invitation}</p>
    </div>
  </div>
</article>

<style>
  /* `--mm` is a millimetre on paper. The page may set it smaller on a narrow screen. */
  .card {
    --ink: var(--invite-field-text);
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    gap: calc(3 * var(--mm));
    inline-size: calc(105 * var(--mm));
    block-size: calc(147.8 * var(--mm));
    padding: calc(9 * var(--mm));
    overflow: hidden;
    background: var(--paper);
    color: var(--ink);
    font-family: var(--invite-font-body);
    font-size: calc(var(--text) * var(--mm));
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  /* The steps of `SIZES` in print-card.ts: title and text. */
  .size-0 {
    --title: 13;
    --text: 4.2;
  }
  .size-1 {
    --title: 10.5;
    --text: 4;
  }
  .size-2 {
    --title: 8.5;
    --text: 3.8;
  }
  .size-3 {
    --title: 7;
    --text: 3.5;
  }
  .size-4 {
    --title: 5.6;
    --text: 3.2;
  }
  .size-5 {
    --title: 4.6;
    --text: 2.8;
  }
  .size-6 {
    --title: 4;
    --text: 2.4;
  }
  .size-7 {
    --title: 3.4;
    --text: 2.1;
  }

  .texts {
    display: grid;
    align-content: start;
    gap: 0.5em;
    min-block-size: 0;
    /* Whatever has no room ends here, so that nothing ever reaches the code below. */
    clip-path: inset(-100vmax -100vmax 0);
  }

  .title {
    font-family: var(--invite-font-display);
    font-size: calc(var(--title) * var(--mm));
    font-stretch: var(--invite-width-display);
    font-style: var(--invite-style-display);
    font-weight: var(--invite-weight-display);
    letter-spacing: -0.015em;
    line-height: 1.05;
    hyphens: auto;
  }

  .when {
    font-size: 1.1em;
    font-weight: var(--weight-heading);
  }

  .when span {
    display: block;
  }

  .place {
    font-weight: var(--weight-heading);
  }

  .address {
    margin-block-start: -0.5em;
    white-space: pre-line;
  }

  .reply {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: calc(6 * var(--mm));
    font-size: calc(3 * var(--mm));
  }

  /* 32 millimetres, with at least four modules of free space on every side. */
  .code {
    display: block;
    inline-size: calc(32 * var(--mm));
    block-size: calc(32 * var(--mm));
    margin-block: calc(5.2 * var(--mm)) 0;
    fill: var(--paper-ink);
  }

  .address-of-invitation {
    margin-block-start: 0.7em;
    /* Tells apart what looks alike in others, such as I, l and 1. Any character may end a line. */
    font-family: var(--font-code);
    font-weight: var(--weight-heading);
    line-height: 1.4;
    word-break: break-all;
  }

  .sky {
    display: none;
  }

  .plakat .texts {
    border-block-start: calc(6 * var(--mm)) solid var(--invite-bg);
    padding-block-start: calc(4 * var(--mm));
  }

  .plakat .when {
    border-block-start: calc(1.2 * var(--mm)) solid var(--ink);
    padding-block-start: 0.4em;
    margin-block-start: 0.3em;
  }

  .papiergarten {
    grid-template-rows: auto minmax(0, 1fr) auto;
    padding-block-start: calc(6 * var(--mm));
  }

  .papiergarten .sky {
    display: block;
    margin-inline: calc(-3 * var(--mm));
  }

  .papiergarten .sky > :global(svg) {
    display: block;
    inline-size: 100%;
    block-size: calc(12 * var(--mm));
  }

  /* The frame also leaves the code its free space. */
  .briefkarte {
    padding: calc(10.2 * var(--mm));
    outline: calc(1.2 * var(--mm)) double var(--ink);
    outline-offset: calc(-5 * var(--mm));
    text-align: center;
  }

  .briefkarte .texts {
    align-content: safe center;
  }
</style>
