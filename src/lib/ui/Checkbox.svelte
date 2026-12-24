<script lang="ts">
  /**
   * One thing that is either on or off. Always sends `no`, and `yes` as well when it is checked, so
   * that the server can tell an empty box from a form without it. See `readCheckbox`.
   */
  interface Props {
    label: string;
    name: string;
    hint?: string;
    checked?: boolean;
    disabled?: boolean;
  }
  let { label, name, hint, checked = false, disabled }: Props = $props();
  const id = $props.id();
  // Svelte keeps what somebody has chosen before the scripts arrive.
  let isChecked = $derived(checked);
</script>

<div class="checkbox" data-field>
  <input type="hidden" {name} value="no" {disabled} />
  <input
    {id}
    {name}
    type="checkbox"
    value="yes"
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

  [type='checkbox'] {
    inline-size: var(--space-6);
    block-size: var(--space-6);
    margin: 0;
    accent-color: var(--color-selected);
    cursor: pointer;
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

  :disabled,
  :disabled + label {
    color: var(--color-text-muted);
    cursor: not-allowed;
  }
</style>
