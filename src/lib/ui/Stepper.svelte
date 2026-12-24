<script lang="ts">
  import { onMount } from 'svelte';
  import { m } from '#lib/paraglide/messages.js';
  import { keepEarlyInput } from './early-value.ts';
  import FieldError from './FieldError.svelte';

  /** A number field. With JavaScript it gets a button for less and one for more. */
  interface Props {
    label: string;
    name: string;
    /** A text is what the server gives back when it is not a valid number. */
    value?: number | string | null;
    min?: number;
    max?: number;
    hint?: string;
    error?: string;
    disabled?: boolean;
    required?: boolean;
    autofocus?: boolean;
  }
  let {
    label,
    name,
    min = 0,
    max,
    value = $bindable(min),
    hint,
    error,
    disabled,
    required,
    autofocus
  }: Props = $props();
  const id = $props.id();
  keepEarlyInput(id);

  let input: HTMLInputElement;
  let hasScript = $state(false);
  let announcement = $state('');
  onMount(() => {
    hasScript = true;
  });

  function step(direction: 'stepUp' | 'stepDown') {
    // The browser respects the limits.
    input[direction]();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    // The focus stays on the button, so the new number has to be announced.
    announcement = input.value;
  }

  const current = $derived(Number(value ?? min));

  interface StepButton {
    text: string;
    sign: string;
    atLimit: boolean;
    press: () => void;
  }
  const less = $derived<StepButton>({
    text: m.ui_less({ label }),
    sign: '−',
    atLimit: current <= min,
    press: () => step('stepDown')
  });
  const more = $derived<StepButton>({
    text: m.ui_more({ label }),
    sign: '+',
    atLimit: max !== undefined && current >= max,
    press: () => step('stepUp')
  });
</script>

{#snippet button({ text, sign, atLimit, press }: StepButton)}
  <!-- Not disabled at the limit, because the button would lose the focus. -->
  <button
    type="button"
    aria-label={text}
    aria-disabled={atLimit || undefined}
    {disabled}
    onclick={press}
  >
    <span aria-hidden="true">{sign}</span>
  </button>
{/snippet}

<div class="stepper" data-field>
  <div class="text">
    <label for={id}>{label}</label>
  </div>
  <div class={['controls', { invalid: error }]}>
    {#if hasScript}
      {@render button(less)}
    {/if}
    <!-- svelte-ignore a11y_autofocus -->
    <input
      {id}
      {name}
      {min}
      {max}
      {disabled}
      {required}
      {autofocus}
      type="number"
      step="1"
      inputmode="numeric"
      aria-invalid={error ? true : undefined}
      aria-describedby={[hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') ||
        undefined}
      bind:this={input}
      bind:value
    />
    {#if hasScript}
      {@render button(more)}
    {/if}
  </div>
  <!-- Below both, because a sentence beside the buttons would be very narrow on a phone. -->
  {#if hint}<p class="hint" id="{id}-hint">{hint}</p>{/if}
  <span class="visually-hidden" aria-live="polite">{announcement}</span>
  <div class="error"><FieldError id="{id}-error" {error} /></div>
</div>

<style>
  .stepper {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-4);
    padding-block: var(--space-2);
    border-block-end: var(--border) solid var(--color-line);
  }

  .text {
    flex: 1 1 var(--column-number);
    min-inline-size: 0;
  }

  .hint {
    flex-basis: 100%;
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }

  .controls {
    display: flex;
    max-inline-size: 100%;
    min-inline-size: 0;
    gap: var(--space-2);
    margin-inline-start: auto;
  }

  .error {
    flex-basis: 100%;
  }

  .error:not(:has(p)) {
    display: none;
  }

  input,
  button {
    min-block-size: var(--target);
    margin: 0;
    border: var(--border-strong) solid var(--color-field-border);
    border-radius: var(--radius-field);
    font-weight: var(--weight-strong);
    text-align: center;
  }

  input {
    inline-size: var(--counter-native);
    min-inline-size: 0;
    padding: var(--space-1) 0;
    background: var(--color-field-bg);
    color: var(--color-field-text);
  }

  /*
   * The own buttons replace the small arrows of the browser. This does not wait for the scripts: a
   * field that changes its width while it has the focus makes some browsers scroll to it.
   */
  @media (scripting: enabled) {
    input {
      inline-size: var(--counter);
      appearance: textfield;
    }

    input::-webkit-inner-spin-button {
      appearance: none;
      margin: 0;
    }
  }

  button {
    flex: 0 1 var(--target);
    min-inline-size: var(--target-least);
    padding: 0;
    background: transparent;
    font-size: var(--text-lg);
    line-height: var(--leading-none);
    cursor: pointer;
    transition:
      background-color var(--duration) var(--ease),
      color var(--duration) var(--ease);
  }

  button:hover {
    background: var(--color-text);
    color: var(--color-bg);
  }

  .invalid input {
    border: var(--rule) solid var(--color-danger);
  }

  :is(input, button):disabled,
  button[aria-disabled] {
    border-style: dashed;
    background: transparent;
    color: var(--color-text-muted);
    opacity: 1;
    cursor: not-allowed;
  }
</style>
