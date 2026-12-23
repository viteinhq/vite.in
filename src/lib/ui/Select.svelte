<script lang="ts">
  import type { HTMLSelectAttributes } from 'svelte/elements';
  import { earlyValue } from './early-value.ts';
  import Field from './Field.svelte';

  interface Props extends Omit<HTMLSelectAttributes, 'id' | 'multiple'> {
    label: string;
    hint?: string;
    error?: string;
    options: { value: string; label: string }[];
    value?: string;
  }
  let { label, hint, error, options, value = $bindable(), ...rest }: Props = $props();
  const id = $props.id();
  value = earlyValue(id) ?? value;
</script>

<Field {id} {label} {hint} {error}>
  {#snippet control(attributes)}
    <span class="select">
      <select {...rest} {...attributes} bind:value>
        {#each options as option (option.value)}
          <option value={option.value}>{option.label}</option>
        {/each}
      </select>
    </span>
  {/snippet}
</Field>

<style>
  .select {
    position: relative;
    display: block;
    color: var(--color-field-text);
  }

  .select:has(:disabled) {
    color: var(--color-text-muted);
  }

  /* An arrow made of two borders, because the one of the browser differs everywhere. */
  .select::after {
    content: '';
    position: absolute;
    inset-block-start: 50%;
    inset-inline-end: var(--space-5);
    inline-size: var(--arrow);
    block-size: var(--arrow);
    border: solid;
    border-width: 0 var(--border-strong) var(--border-strong) 0;
    translate: 0 -70%;
    rotate: 45deg;
    pointer-events: none;
  }

  select {
    appearance: none;
    padding-inline-end: var(--space-12);
    text-overflow: ellipsis;
  }

  option {
    background: var(--color-field-bg);
    color: var(--color-field-text);
  }
</style>
