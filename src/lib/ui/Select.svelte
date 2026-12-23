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
  const isUnknown = (given = value) =>
    given !== undefined && !options.some((option) => option.value === given);
  // Read before the early value, so that server and browser render the same options.
  const startsEmpty = isUnknown();
  value = earlyValue(id) ?? value;
</script>

<Field {id} {label} {hint} {error}>
  {#snippet control(attributes)}
    <span class="select">
      <select
        {...rest}
        {...attributes}
        bind:value={() => (isUnknown() ? '' : value), (chosen) => (value = chosen)}
      >
        <!-- Shows that nothing is chosen. A browser neither sends it nor accepts it as required. -->
        {#if startsEmpty || isUnknown()}
          <option value="" disabled></option>
        {/if}
        {#each options as option, index (index)}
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

  .select:has(select:disabled) {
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
