<script lang="ts">
  import type { Snippet } from 'svelte';
  import FieldError from './FieldError.svelte';

  /** Label, hint and error around one control. Used by the fields, not by pages. */
  interface Props {
    id: string;
    label: string;
    hint?: string;
    error?: string;
    /** Receives the attributes that connect the control with its label, hint and error. */
    control: Snippet<
      [{ id: string; 'aria-describedby': string | undefined; 'aria-invalid': true | undefined }]
    >;
  }
  let { id, label, hint, error, control }: Props = $props();
</script>

<div class="field" data-field>
  <label for={id}>{label}</label>
  {#if hint}<p class="hint" id="{id}-hint">{hint}</p>{/if}
  {@render control({
    id,
    'aria-describedby':
      [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined,
    'aria-invalid': error ? true : undefined
  })}
  <FieldError id="{id}-error" {error} />
</div>

<style>
  .field {
    display: grid;
    gap: var(--space-2);
    min-inline-size: 0;
  }

  label {
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
  }

  .hint {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }

  .field :global(:is(input, select, textarea)) {
    inline-size: 100%;
    min-inline-size: 0;
    min-block-size: var(--control);
    margin: 0;
    padding: var(--space-3) var(--space-4);
    border: var(--border-strong) solid var(--color-field-border);
    border-radius: var(--radius-field);
    background: var(--color-field-bg);
    color: var(--color-field-text);
    line-height: var(--leading-heading);
    transition: border-color var(--duration) var(--ease);
  }

  .field :global(::placeholder) {
    color: var(--color-field-muted);
    opacity: 1;
  }

  .field :global(:is(input, select, textarea):hover) {
    border-color: var(--color-text);
  }

  .field :global([aria-invalid]),
  .field :global([aria-invalid]:hover) {
    border: var(--rule) solid var(--color-danger);
  }

  .field :global(:is(input, select, textarea):disabled) {
    border: var(--border-strong) dashed var(--color-field-border);
    background: transparent;
    color: var(--color-text-muted);
    opacity: 1;
    cursor: not-allowed;
  }
</style>
