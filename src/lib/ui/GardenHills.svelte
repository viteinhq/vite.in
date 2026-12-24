<script lang="ts">
  /**
   * The lower half of the paper garden: three layers of hills with leaves and flowers. The front one
   * has the colour of the area below, so the garden continues there. A phone shows the middle.
   * Every shape is in the page once, so that the drawing stays small. Their names are fixed: they are
   * the same in every invitation, also when a page shows several.
   */

  const HILLS = {
    back: 'M0 62C110 20 230 6 350 34S560 84 690 40 900 4 1030 34 1290 92 1440 44V230H0Z',
    middle: 'M0 128C130 70 290 66 420 104S620 150 750 108 960 70 1090 112 1310 148 1440 96V230H0Z',
    front:
      'M0 184C160 214 300 200 440 184S640 160 760 184 960 214 1100 192 1310 166 1440 190V230H0Z'
  };

  /** Large leaves between the hills. */
  const LEAVES = [
    { x: 66, y: 204, size: 0.9, turn: -14 },
    { x: 104, y: 206, size: 1.15, turn: 16 },
    { x: 316, y: 206, size: 1, turn: -24 },
    { x: 346, y: 208, size: 1.25, turn: 8 },
    { x: 478, y: 200, size: 0.8, turn: 26 },
    { x: 588, y: 196, size: 1.05, turn: -6 },
    { x: 634, y: 194, size: 0.9, turn: 24 },
    { x: 706, y: 196, size: 0.62, turn: 38 },
    { x: 792, y: 200, size: 0.8, turn: -28 },
    { x: 828, y: 204, size: 1.08, turn: 6 },
    { x: 960, y: 210, size: 0.8, turn: -30 },
    { x: 990, y: 210, size: 1.2, turn: 4 },
    { x: 1150, y: 206, size: 0.9, turn: 26 },
    { x: 1236, y: 200, size: 1.2, turn: -10 },
    { x: 1276, y: 198, size: 0.95, turn: 20 },
    { x: 1400, y: 204, size: 1.1, turn: -8 }
  ];

  const FLOWERS = [
    { x: 150, y: 96, kind: 'cross', color: 'three', heart: 'four', size: 0.95 },
    { x: 238, y: 122, kind: 'daisy', color: 'one', heart: 'two', size: 0.8 },
    { x: 412, y: 108, kind: 'tulip', color: 'four', heart: 'two', size: 1 },
    { x: 566, y: 92, kind: 'cross', color: 'one', heart: 'two', size: 1 },
    { x: 676, y: 148, kind: 'daisy', color: 'three', heart: 'two', size: 0.55 },
    { x: 756, y: 134, kind: 'tulip', color: 'four', heart: 'two', size: 0.72 },
    { x: 872, y: 104, kind: 'cross', color: 'three', heart: 'four', size: 0.95 },
    { x: 1052, y: 118, kind: 'daisy', color: 'one', heart: 'two', size: 0.95 },
    { x: 1104, y: 142, kind: 'tulip', color: 'two', heart: 'four', size: 0.8 },
    { x: 1204, y: 96, kind: 'cross', color: 'four', heart: 'three', size: 0.95 },
    { x: 1344, y: 112, kind: 'daisy', color: 'three', heart: 'two', size: 0.95 }
  ];

  const petals = (count: number) => Array.from({ length: count }, (_, i) => (360 / count) * i);
</script>

<svg
  data-art="garden"
  viewBox="0 0 1440 220"
  preserveAspectRatio="xMidYMax slice"
  aria-hidden="true"
  focusable="false"
>
  <defs>
    <g id="garden-leaf">
      <path class="shade" d="M5-2C-24-30-22-74 7-108 32-74 32-30 5-2Z" />
      <path class="leaf" d="M0 0C-28-30-26-76 2-110 27-76 27-30 0 0Z" />
      <path class="rib" d="M0-6Q-2-60 2-94M0-30-11-44M0-30 11-46M0-54-11-68M1-54 11-70" />
    </g>
    <path id="garden-blade" d="M0 0Q22-26 40-24 32 2 0 0ZM0 14Q-22-10-38-6-28 16 0 14Z" />
    <g id="garden-cross">
      {#each petals(4) as turn (turn)}
        <ellipse class="shade" cx="3" cy="-14" rx="9" ry="14.5" transform="rotate({turn})" />
      {/each}
      {#each petals(4) as turn (turn)}
        <ellipse cy="-16" rx="9" ry="14" transform="rotate({turn})" />
      {/each}
    </g>
    <g id="garden-daisy">
      <circle class="shade" cx="3" cy="4" r="25" />
      {#each petals(9) as turn (turn)}
        <ellipse cy="-17" rx="6" ry="12" transform="rotate({turn})" />
      {/each}
    </g>
    <g id="garden-tulip">
      <path class="shade" d="M-15-17-7-8 3-23 13-8 21-17V7Q21 25 3 25T-15 7Z" />
      <path d="M-18-20-9-10 0-26 9-10 18-20V4Q18 22 0 22T-18 4Z" />
    </g>
  </defs>
  <path class="back" d={HILLS.back} />
  <path class="shade" d={HILLS.middle} transform="translate(0 -5)" />
  <path class="middle" d={HILLS.middle} />
  {#each LEAVES as { x, y, size, turn } (x)}
    <use href="#garden-leaf" transform="translate({x} {y}) rotate({turn}) scale({size})" />
  {/each}
  {#each FLOWERS as { x, y, kind, color, heart, size } (x)}
    <path class="stem" d="M{x} {y}Q{x - 7} {(y + 220) / 2} {x} 226" />
    <use
      class="blade"
      href="#garden-blade"
      transform="translate({x - 3} {y + 78 * size}) scale({size})"
    />
    <g transform="translate({x} {y}) scale({size})">
      <use class={color} href="#garden-{kind}" />
      {#if kind === 'tulip'}
        <path class={heart} d="M0-4Q8 6 0 16-8 6 0-4Z" />
      {:else}
        <circle class={heart} r={kind === 'cross' ? 8 : 9} />
      {/if}
    </g>
  {/each}
  <path class="shade" d={HILLS.front} transform="translate(0 -5)" />
  <path class="front" d={HILLS.front} />
</svg>

<style>
  svg {
    display: var(--invite-art);
    pointer-events: none;
  }

  .back {
    fill: var(--garden-back);
  }

  .middle {
    fill: var(--garden-middle);
  }

  .front {
    fill: var(--invite-bg);
  }

  .shade {
    fill: var(--garden-wire);
    opacity: 0.22;
  }

  .leaf {
    fill: var(--garden-leaf);
  }

  .rib {
    fill: none;
    stroke: var(--garden-middle);
    stroke-width: 2.5;
  }

  .stem {
    fill: none;
    stroke: var(--garden-stem);
    stroke-width: 4;
  }

  .blade {
    fill: var(--garden-stem);
  }

  .one {
    fill: var(--garden-one);
  }

  .two {
    fill: var(--garden-two);
  }

  .three {
    fill: var(--garden-three);
  }

  .four {
    fill: var(--garden-four);
  }
</style>
