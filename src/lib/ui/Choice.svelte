<script lang="ts" generics="Value extends string">
  import FieldError from './FieldError.svelte';

  /** One of a few options, all of them visible. */
  interface Props {
    legend: string;
    name: string;
    options: { value: Value; label: string }[];
    value?: Value;
    hint?: string;
    error?: string;
    disabled?: boolean;
    required?: boolean;
    autofocus?: boolean;
    /** The most important question of the page. */
    large?: boolean;
  }
  let {
    legend,
    name,
    options,
    value = $bindable(),
    hint,
    error,
    disabled,
    required,
    autofocus,
    large
  }: Props = $props();
  const id = $props.id();

  /** Longer texts do not fit beside each other on a phone. */
  const MAX_SHORT = 12;
  const long = $derived(options.some(({ label }) => label.length > MAX_SHORT));
</script>

<!--
  `radiogroup` is the only role here that can be invalid: ARIA allows `aria-invalid` neither on
  the plain group of a fieldset nor on a single radio button.
-->
<fieldset
  data-field
  {disabled}
  role="radiogroup"
  aria-labelledby="{id}-legend"
  aria-invalid={error ? true : undefined}
  class={{ invalid: error, large }}
  aria-describedby={[hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') ||
    undefined}
>
  <legend id="{id}-legend">{legend}</legend>
  {#if hint}<p class="hint" id="{id}-hint">{hint}</p>{/if}
  <div class={['options', { long }]}>
    {#each options as option, index (option.value)}
      <label>
        <!-- svelte-ignore a11y_autofocus -->
        <input
          type="radio"
          {name}
          value={option.value}
          {required}
          autofocus={autofocus && index === 0}
          bind:group={value}
        />
        <span class="face">{option.label}</span>
      </label>
    {/each}
  </div>
  <FieldError id="{id}-error" {error} />
</fieldset>

<style>
  legend {
    padding: 0;
    margin-block-end: var(--space-2);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
  }

  .hint {
    margin-block-end: var(--space-2);
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }

  .large legend {
    margin-block-end: var(--space-3);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-stretch: var(--width-display);
    font-style: var(--style-display);
    font-weight: var(--weight-display);
    letter-spacing: var(--tracking-display);
    line-height: var(--leading-heading);
  }

  .options {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--column-reply)), 1fr));
    gap: var(--space-2);
  }

  /* Whole sentences instead of single words. */
  .long {
    grid-template-columns: minmax(0, 1fr);
  }

  .options:not(:last-child) {
    margin-block-end: var(--space-2);
  }

  label {
    position: relative;
    display: grid;
  }

  /* The real radio button covers the whole area, so that it receives every click. */
  input {
    position: absolute;
    inset: 0;
    inline-size: 100%;
    block-size: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }

  .face {
    display: grid;
    place-items: center;
    min-block-size: var(--control);
    /* No space at the sides: the word is centred, and needs the room where letters are wider. */
    padding: var(--space-2) 0;
    border: var(--border-strong) solid var(--color-selected);
    border-radius: var(--radius);
    font-weight: var(--weight-strong);
    line-height: var(--leading-heading);
    text-align: center;
    transition:
      background-color var(--duration) var(--ease),
      color var(--duration) var(--ease);
  }

  /* Longer words need some, and may take a second line. */
  fieldset:not(.large) .face {
    padding-inline: var(--space-2);
  }

  fieldset:not(.large) .long .face {
    justify-items: start;
    /* The tick stands at the end. */
    padding-inline: var(--space-4) var(--space-8);
    text-align: start;
  }

  input:hover + .face {
    text-decoration: underline;
    text-decoration-thickness: var(--border-strong);
    text-underline-offset: var(--underline-offset);
  }

  input:checked + .face {
    background: var(--color-selected);
    color: var(--color-on-selected);
  }

  /* A tick, so that the choice does not depend on the colour. */
  input:checked + .face::after {
    content: '';
    position: absolute;
    inset-block-start: var(--tick-top);
    inset-inline-end: var(--tick-end);
    inline-size: var(--tick-width);
    block-size: var(--tick-height);
    border: solid;
    border-width: 0 var(--focus-width) var(--focus-width) 0;
    rotate: 45deg;
  }

  input:focus-visible + .face {
    outline: var(--focus-width) solid var(--color-focus);
    outline-offset: var(--focus-offset);
  }

  .invalid .face {
    border: var(--rule) solid var(--color-danger);
  }

  input:disabled {
    cursor: not-allowed;
  }

  input:disabled + .face {
    border: var(--border-strong) dashed var(--color-field-border);
    background: transparent;
    color: var(--color-text-muted);
    text-decoration: none;
  }

  @media (forced-colors: active) {
    input:checked + .face {
      --thicker: calc(var(--rule) - var(--border-strong));
      border-width: var(--rule);
      padding-block: calc(var(--space-2) - var(--thicker));
    }
  }
</style>
