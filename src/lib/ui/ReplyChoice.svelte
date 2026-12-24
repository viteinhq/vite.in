<script lang="ts">
  import { RESPONSE_LABELS, RESPONSE_STATUS, type ResponseStatus } from '#lib/response.ts';
  import FieldError from './FieldError.svelte';

  interface Props {
    legend: string;
    name: string;
    value?: ResponseStatus;
    error?: string;
    disabled?: boolean;
    required?: boolean;
    autofocus?: boolean;
  }
  let { legend, name, value = $bindable(), error, disabled, required, autofocus }: Props = $props();
  const id = $props.id();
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
  class={{ invalid: error }}
  aria-describedby={error ? `${id}-error` : undefined}
>
  <legend id="{id}-legend">{legend}</legend>
  <div class="options">
    {#each RESPONSE_STATUS as status, index (status)}
      <label>
        <!-- svelte-ignore a11y_autofocus -->
        <input
          type="radio"
          {name}
          value={status}
          {required}
          autofocus={autofocus && index === 0}
          bind:group={value}
        />
        <span class="face">{RESPONSE_LABELS[status]()}</span>
      </label>
    {/each}
  </div>
  <FieldError id="{id}-error" {error} />
</fieldset>

<style>
  legend {
    padding: 0;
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
      /* The surface keeps its height. */
      padding-block: calc(var(--space-2) - var(--thicker));
    }
  }
</style>
