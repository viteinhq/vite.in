<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import FieldError from './FieldError.svelte';

  type Reply = 'yes' | 'maybe' | 'no';
  interface Props {
    legend: string;
    name: string;
    value?: Reply;
    error?: string;
    disabled?: boolean;
    required?: boolean;
  }
  let { legend, name, value = $bindable(), error, disabled, required }: Props = $props();
  const id = $props.id();
  const replies: { reply: Reply; label: () => string }[] = [
    { reply: 'yes', label: m.reply_yes },
    { reply: 'maybe', label: m.reply_maybe },
    { reply: 'no', label: m.reply_no }
  ];
</script>

<!--
  `radiogroup` is the only role here that can be invalid: ARIA allows `aria-invalid` neither on
  the plain group of a fieldset nor on a single radio button.
-->
<fieldset
  {disabled}
  role="radiogroup"
  aria-labelledby="{id}-legend"
  aria-invalid={error ? true : undefined}
  class={{ invalid: error }}
  aria-describedby={error ? `${id}-error` : undefined}
>
  <legend id="{id}-legend">{legend}</legend>
  <div class="options">
    {#each replies as { reply, label } (reply)}
      <label>
        <input type="radio" {name} value={reply} {required} bind:group={value} />
        <span class="face">{label()}</span>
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
    padding: var(--space-2) var(--space-1);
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
      border-width: var(--rule);
    }
  }
</style>
