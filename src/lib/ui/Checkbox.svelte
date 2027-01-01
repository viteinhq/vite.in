<script lang="ts">
  /**
   * One thing that is either on or off. Always sends `no`, and `yes` as well when it is checked, so
   * that the server can tell an empty box from a form without it. See `readCheckbox`.
   *
   * With a `value`, it is one of several with the same name. Then it only sends this when checked.
   */
  interface Props {
    label: string;
    name: string;
    value?: string;
    hint?: string;
    checked?: boolean;
    disabled?: boolean;
  }
  let { label, name, value, hint, checked = false, disabled }: Props = $props();
  const id = $props.id();
  // Svelte keeps what somebody has chosen before the scripts arrive.
  let isChecked = $derived(checked);
</script>

<div class="checkbox" data-field>
  {#if value === undefined}<input type="hidden" {name} value="no" {disabled} />{/if}
  <input
    {id}
    {name}
    type="checkbox"
    value={value ?? 'yes'}
    {disabled}
    aria-describedby={hint && `${id}-hint`}
    bind:checked={isChecked}
  />
  <label for={id}>{label}</label>
  {#if hint}<p id="{id}-hint">{hint}</p>{/if}
</div>

<style>
  .checkbox {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    column-gap: var(--space-3);
  }

  /* Drawn here, because browsers give it a thin edge and no room for a finger. */
  [type='checkbox'] {
    position: relative;
    inline-size: var(--target);
    block-size: var(--target);
    margin: 0;
    border: var(--border-strong) solid var(--color-field-border);
    border-radius: var(--radius);
    background: var(--color-field-bg);
    appearance: none;
    cursor: pointer;
  }

  [type='checkbox']:checked {
    border-color: var(--color-selected);
    background: var(--color-selected);
    color: var(--color-on-selected);
  }

  [type='checkbox']:checked::after {
    content: '✓' / '';
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-size: var(--text-lg);
    font-weight: var(--weight-heading);
    line-height: var(--leading-none);
  }

  label {
    display: flex;
    align-items: center;
    min-block-size: var(--target);
    font-weight: var(--weight-strong);
    line-height: var(--leading-heading);
    cursor: pointer;
  }

  p {
    grid-column: 2;
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }

  [type='checkbox']:disabled {
    border-style: dashed;
    background: transparent;
  }

  :disabled,
  :disabled + label {
    color: var(--color-text-muted);
    cursor: not-allowed;
  }
</style>
