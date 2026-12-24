<script lang="ts">
  import { isFlat, roomFor } from '#lib/highlight.ts';

  /**
   * What stands out most in an invitation. The template decides how large it is and what surrounds
   * it. Without a highlight, it also chooses what takes its place: the day, a letter or neither.
   */
  interface Props {
    /** Chosen by the host, so everybody gets to know it. */
    highlight?: string;
    /** These two repeat what the invitation says anyway, so nobody has to hear them. */
    day?: string;
    initial?: string;
  }
  let { highlight, day, initial }: Props = $props();
</script>

{#snippet text(value: string)}
  {@const { tenths, wide, fitted, parts } = roomFor(value)}
  <!-- Attributes instead of a style, which the Content-Security-Policy would not allow. -->
  <span
    class={['text', { flat: isFlat(value), round: value.endsWith('0') }]}
    data-whole={Math.floor(tenths / 10)}
    data-tenth={tenths % 10}
    data-wide={wide}
    data-fitted={fitted}
  >
    {#if fitted}
      <!-- A picture of letters always has the length that it should have, whatever the font does. -->
      <span class="visually-hidden">{value}</span><span aria-hidden="true">
        {#each parts as { text, length }, index (index)}{#if length}<svg
              width="{length}em"
              viewBox="0 0 {length * 100} 190"
              focusable="false"
            >
              <text
                y="138"
                font-size="100"
                textLength={length * 100}
                lengthAdjust="spacingAndGlyphs"
              >
                {text}
              </text>
            </svg>{:else}{text}{/if}{/each}
      </span>
    {:else}
      {value}
    {/if}
  </span>
{/snippet}

<div class={['figure', { given: highlight }]}>
  {#if highlight}
    <p class="highlight">{@render text(highlight)}</p>
  {:else}
    {#if day}<span class="day" aria-hidden="true">{@render text(day)}</span>{/if}
    {#if initial}<span class="initial" aria-hidden="true">{@render text(initial)}</span>{/if}
  {/if}
</div>

<style>
  .figure {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    place-items: center;
    justify-self: var(--invite-figure-justify);
    max-inline-size: 100%;
    min-inline-size: var(--invite-figure-size);
    min-block-size: var(--invite-figure-size);
    padding: var(--invite-figure-space);
    border: var(--invite-figure-ring) solid;
    border-radius: var(--invite-figure-radius);
    background: var(--invite-disc);
    color: var(--invite-on-disc);
  }

  .given {
    min-inline-size: var(--invite-figure-size-given);
    min-block-size: var(--invite-figure-size-given);
  }

  /* The second, finer line of a monogram. */
  .figure::after {
    content: '';
    position: absolute;
    inset: var(--ring-gap);
    border: var(--invite-figure-ring) solid;
    border-radius: inherit;
    opacity: 0.45;
    pointer-events: none;
  }

  .day {
    display: var(--invite-day);
  }

  .initial {
    display: var(--invite-initial);
  }

  /* The text itself has a box, see below. */
  .highlight {
    display: contents;
  }

  :is(.day, .initial) {
    min-inline-size: 0;
    max-inline-size: 100%;
    line-height: var(--leading-none);
  }

  /*
   * As large as the room allows: the room divided by what the text needs of it. Characters can have
   * any number of marks above and below them. They never leave this box.
   */
  .text {
    --whole: 0;
    --tenth: 0;
    --wide: 0;
    --fitted: 0;
    --need: calc(
      (var(--whole) + var(--tenth) / 10) * var(--invite-figure-scale) + var(--wide) *
        var(--wide-character) + var(--fitted) + var(--invite-figure-extra)
    );
    position: relative;
    display: block;
    /* Letters may stand out a little at the sides, so the box is wider than its place. */
    max-inline-size: calc(100% + 2 * var(--invite-figure-overhang));
    margin-inline: calc(-1 * var(--invite-figure-overhang));
    padding-inline: var(--invite-figure-overhang);
    overflow: clip;
    font-family: var(--font-display);
    font-size: clamp(
      var(--invite-figure-min),
      calc(var(--invite-figure-room) / var(--need)),
      var(--invite-figure-max)
    );
    font-stretch: var(--invite-figure-stretch);
    font-style: var(--style-display);
    font-weight: var(--weight-display);
    line-height: var(--leading-marks);
    white-space: nowrap;
  }

  .flat {
    line-height: var(--invite-figure-leading);
  }

  svg {
    display: inline-block;
    block-size: var(--drawn-height);
    vertical-align: var(--drawn-line);
    /* Slanted letters lean out of their length. The box around the text cuts what goes too far. */
    overflow: visible;
    fill: currentColor;
  }

  .text::after {
    content: '';
    display: var(--invite-dot);
    inline-size: var(--dot);
    block-size: var(--dot);
    margin-inline-start: var(--dot-gap);
    border-radius: 50%;
    background: var(--invite-accent);
  }

  /* A nought at the end already has a place for it. */
  .round {
    --invite-figure-extra: 0.05;
  }

  .round::after {
    position: absolute;
    inset-block-end: var(--dot-bottom);
    inset-inline-end: calc(var(--dot-end) + var(--invite-figure-overhang));
    inline-size: var(--dot-inside);
    block-size: var(--dot-inside);
  }

  [data-whole='1'] {
    --whole: 1;
  }

  [data-whole='2'] {
    --whole: 2;
  }

  [data-whole='3'] {
    --whole: 3;
  }

  [data-whole='4'] {
    --whole: 4;
  }

  [data-tenth='1'] {
    --tenth: 1;
  }

  [data-tenth='2'] {
    --tenth: 2;
  }

  [data-tenth='3'] {
    --tenth: 3;
  }

  [data-tenth='4'] {
    --tenth: 4;
  }

  [data-tenth='5'] {
    --tenth: 5;
  }

  [data-tenth='6'] {
    --tenth: 6;
  }

  [data-tenth='7'] {
    --tenth: 7;
  }

  [data-tenth='8'] {
    --tenth: 8;
  }

  [data-tenth='9'] {
    --tenth: 9;
  }

  [data-fitted='1'] {
    --fitted: 1;
  }

  [data-fitted='2'] {
    --fitted: 2;
  }

  [data-fitted='3'] {
    --fitted: 3;
  }

  [data-fitted='4'] {
    --fitted: 4;
  }

  [data-fitted='5'] {
    --fitted: 5;
  }

  [data-fitted='6'] {
    --fitted: 6;
  }

  [data-wide='1'] {
    --wide: 1;
  }

  [data-wide='2'] {
    --wide: 2;
  }

  [data-wide='3'] {
    --wide: 3;
  }

  [data-wide='4'] {
    --wide: 4;
  }

  [data-wide='5'] {
    --wide: 5;
  }

  [data-wide='6'] {
    --wide: 6;
  }
</style>
