<script lang="ts">
  import type { Theme } from './themes.ts';

  /** A small picture of a template. It has no text, so it needs none of the fonts. */
  interface Props {
    theme: Theme;
  }
  let { theme }: Props = $props();
</script>

<span data-theme={theme} data-variant="1">
  <svg
    data-art="garden"
    viewBox="0 0 108 72"
    preserveAspectRatio="xMidYMid slice"
    aria-hidden="true"
    focusable="false"
  >
    {#if theme === 'plakat'}
      <path class="bg" d="M0 0H108V72H0Z" />
      <path class="text" d="M27 6H64V11H27Z" />
      <path
        class="text"
        fill-rule="evenodd"
        d="M40 15H51V38H55V46H51V54H41V46H26V38ZM41 38V26L34 38Z"
      />
      <path
        class="text"
        fill-rule="evenodd"
        d="M58 27a12 12 0 0 1 24 0V42a12 12 0 0 1-24 0ZM67 26V43a3 3 0 0 0 6 0V26a3 3 0 0 0-6 0Z"
      />
      <circle class="accent" cx="88" cy="50" r="4" />
      <path class="form" d="M0 59H108V72H0Z" />
    {:else if theme === 'papiergarten'}
      <path class="scene" d="M0 0H108V72H0Z" />
      <path class="wire" d="M-4 6Q30 24 56 8T112 6" />
      <circle class="disc" cx="80" cy="28" r="11" />
      <ellipse class="one" cx="24" cy="21" rx="6.5" ry="7.5" />
      <ellipse class="two" cx="46" cy="19" rx="7" ry="6" />
      <path class="three" d="M65 9 71 16 65 23 59 16Z" />
      <path class="back" d="M0 44C18 34 34 40 52 46S88 42 108 36V72H0Z" />
      <path class="middle" d="M0 54C20 48 40 60 60 54S94 50 108 54V72H0Z" />
      <path class="stem" d="M19 48V72M91 50V72" />
      <path class="leaf" d="M54 68C46 60 48 50 54 44 62 52 62 62 54 68Z" />
      <circle class="one" cx="19" cy="35" r="4.5" />
      <circle class="one" cx="19" cy="47" r="4.5" />
      <circle class="one" cx="13" cy="41" r="4.5" />
      <circle class="one" cx="25" cy="41" r="4.5" />
      <circle class="two" cx="19" cy="41" r="3.5" />
      <circle class="three" cx="91" cy="45" r="4.5" />
      <circle class="three" cx="91" cy="55" r="4.5" />
      <circle class="three" cx="86" cy="50" r="4.5" />
      <circle class="three" cx="96" cy="50" r="4.5" />
      <circle class="four" cx="91" cy="50" r="3.5" />
    {:else}
      <path class="form" d="M0 0H108V72H0Z" />
      <path class="bg" d="M26 5H82V67H26Z" />
      <path class="frame" d="M28.5 7.5H79.5V64.5H28.5Z" />
      <circle class="ring" cx="54" cy="19" r="7" />
      <path class="ring" d="M54.5 15.5 52.5 22.5H56" />
      <path class="flourish" d="M38 38C40 28 46 28 45 36S52 30 54 35 60 30 62 35 68 38 71 32" />
      <path class="frame" d="M34 47H46M62 47H74M34 52H46M62 52H74" />
      <path class="text" d="M50 45H51.5V54H50ZM54 45H58V46.5H55.5V49H58V54H54V52.5H56.5V50.5H54Z" />
      <path class="frame" d="M42 59H66" />
    {/if}
  </svg>
</span>

<style>
  span,
  svg {
    display: block;
    inline-size: 100%;
    block-size: 100%;
  }

  svg {
    forced-color-adjust: none;
  }

  .bg {
    fill: var(--invite-bg);
  }

  .form {
    fill: var(--invite-form-bg);
  }

  .scene {
    fill: var(--invite-scene);
  }

  .text {
    fill: var(--invite-text);
  }

  .accent {
    fill: var(--invite-accent);
  }

  .disc {
    fill: var(--invite-disc);
  }

  .frame,
  .ring,
  .flourish,
  .wire,
  .stem {
    fill: none;
    stroke: var(--invite-text);
    stroke-width: 0.8;
  }

  .ring {
    stroke: var(--invite-accent);
  }

  .flourish {
    stroke-width: 1.8;
  }

  .wire {
    stroke: var(--garden-wire);
    stroke-width: 1.2;
  }

  .stem {
    stroke: var(--garden-stem);
    stroke-width: 2;
  }

  .back {
    fill: var(--garden-back);
  }

  .middle {
    fill: var(--invite-bg);
  }

  .leaf {
    fill: var(--garden-middle);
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
