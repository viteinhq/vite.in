<script lang="ts">
  /**
   * The upper half of the paper garden: lanterns on a line. It is drawn for wide screens, a phone
   * shows the middle. Its colours come from `tokens.css`.
   */

  /** Where the line is fixed. It hangs through between two of these places. */
  const POSTS = [-190, 170, 530, 910, 1270, 1630];
  const HEIGHT = 22;
  const SLACK = 124;

  /** The lanterns: between which two posts, how far along, what they look like and how they hang. */
  const LANTERNS = [
    { post: 0, along: 0.68, shape: 'round', color: 'four', cord: 10 },
    { post: 0, along: 0.88, shape: 'star', color: 'three', cord: 20 },
    { post: 1, along: 0.15, shape: 'flat', color: 'two', cord: 14 },
    { post: 1, along: 0.38, shape: 'round', color: 'one', cord: 8 },
    { post: 1, along: 0.62, shape: 'kite', color: 'three', cord: 16 },
    { post: 1, along: 0.85, shape: 'round', color: 'four', cord: 12 },
    { post: 2, along: 0.14, shape: 'round', color: 'one', cord: 22 },
    { post: 2, along: 0.37, shape: 'flat', color: 'two', cord: 14 },
    { post: 2, along: 0.61, shape: 'kite', color: 'three', cord: 6 },
    { post: 2, along: 0.84, shape: 'round', color: 'four', cord: 6 },
    { post: 3, along: 0.15, shape: 'star', color: 'three', cord: 22 },
    { post: 3, along: 0.39, shape: 'flat', color: 'two', cord: 8 },
    { post: 3, along: 0.63, shape: 'round', color: 'one', cord: 14 },
    { post: 3, along: 0.86, shape: 'kite', color: 'four', cord: 16 },
    { post: 4, along: 0.13, shape: 'round', color: 'two', cord: 12 },
    { post: 4, along: 0.34, shape: 'star', color: 'three', cord: 10 }
  ].map(({ post, along, ...lantern }) => {
    const [from = 0, to = 0] = POSTS.slice(post);
    const rest = 1 - along;
    return {
      ...lantern,
      x: Math.round(from + (to - from) * along),
      y: Math.round(HEIGHT * (rest * rest + along * along) + 2 * SLACK * rest * along)
    };
  });

  const line = POSTS.map((x, index) => {
    const before = POSTS[index - 1];
    return before === undefined
      ? `M${x} ${HEIGHT}`
      : `Q${(before + x) / 2} ${SLACK} ${x} ${HEIGHT}`;
  }).join('');
</script>

<svg
  data-art="garden"
  viewBox="0 0 1440 220"
  preserveAspectRatio="xMidYMin slice"
  aria-hidden="true"
  focusable="false"
>
  <path class="wire" d={line} />
  {#each LANTERNS as { x, y, shape, color, cord } (x)}
    <g transform="translate({x} {y})">
      <g class="lantern">
        <path class="wire" d="M0 0V{cord}" />
        <g transform="translate(0 {cord})">
          {#if shape === 'round'}
            <ellipse class="shade" cx="4" cy="26" rx="21" ry="24" />
            <ellipse class={color} cy="23" rx="21" ry="24" />
            <path class="fold" d="M0-1a21 24 0 0 1 0 48Z" />
            <path class="cut" d="M0 1V45M-10 4q-7 19 0 38M10 4q7 19 0 38" />
            <path class="cap" d="M-8-3H8V3H-8ZM-6 44H6V49H-6Z" />
          {:else if shape === 'flat'}
            <ellipse class="shade" cx="4" cy="22" rx="24" ry="20" />
            <ellipse class={color} cy="19" rx="24" ry="20" />
            <path class="fold" d="M0-1a24 20 0 0 1 0 40Z" />
            <path class="cut" d="M-19 10H19M-23 19H23M-19 28H19" />
            <path class="cap" d="M-8-3H8V2H-8ZM-6 37H6V41H-6Z" />
          {:else if shape === 'kite'}
            <path class="shade" d="M4 2 26 26 4 50-18 26Z" />
            <path class={color} d="M0-1 22 23 0 47-22 23Z" />
            <path class="fold" d="M0-1 22 23 0 47Z" />
            <path class="cut" d="M0 4V42M-17 23H17" />
          {:else}
            <path
              class="shade"
              transform="translate(4 27)"
              d="M0-27 7-9 26-8 11 4 16 22 0 12-16 22-11 4-26-8-7-9Z"
            />
            <path
              class={color}
              transform="translate(0 24)"
              d="M0-27 7-9 26-8 11 4 16 22 0 12-16 22-11 4-26-8-7-9Z"
            />
            <path class="fold" transform="translate(0 24)" d="M0-27 7-9 26-8 11 4 16 22 0 12Z" />
          {/if}
        </g>
      </g>
    </g>
  {/each}
</svg>

<style>
  svg {
    display: var(--invite-art);
    pointer-events: none;
  }

  .wire {
    fill: none;
    stroke: var(--garden-wire);
    stroke-width: 2.5;
  }

  .cap {
    fill: var(--garden-wire);
  }

  .shade {
    fill: var(--garden-wire);
    opacity: 0.22;
  }

  .fold {
    fill: var(--garden-wire);
    opacity: 0.14;
  }

  .cut {
    fill: none;
    stroke: var(--garden-wire);
    stroke-width: 2;
    opacity: 0.45;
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

  .lantern {
    transform-box: fill-box;
    transform-origin: 50% 0;
  }

  /* A breath of wind when the page opens, then everything hangs still. */
  @media (prefers-reduced-motion: no-preference) {
    .lantern {
      animation: sway var(--sway) ease-in-out;
    }

    g:nth-of-type(even) > .lantern {
      animation-direction: reverse;
    }
  }

  @keyframes sway {
    20% {
      rotate: 5deg;
    }

    45% {
      rotate: -4deg;
    }

    70% {
      rotate: 2deg;
    }
  }
</style>
