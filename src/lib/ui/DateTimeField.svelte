<script lang="ts">
  import { browser } from '$app/env';
  import Field from './Field.svelte';
  import FieldError from './FieldError.svelte';

  /** Date and time as two native fields, because not every browser knows a combined one. */
  interface Props {
    legend: string;
    dateLabel: string;
    timeLabel: string;
    dateName: string;
    timeName: string;
    /** Such as `2027-06-12`. */
    date?: string;
    /** Such as `18:00`. */
    time?: string;
    error?: string;
    disabled?: boolean;
    required?: boolean;
  }
  let {
    legend,
    dateLabel,
    timeLabel,
    dateName,
    timeName,
    date = $bindable(''),
    time = $bindable(''),
    error,
    disabled,
    required
  }: Props = $props();
  const id = $props.id();
  // Without a value, the server leaves the attribute out. Svelte would remove it when the scripts
  // arrive, and the browser would discard a date that is only half entered at that moment.
  const shown = (value: string) => (browser ? value : value || undefined);
  // The error belongs to both fields, so it stands below them only once.
  const state = $derived({
    disabled,
    required,
    'aria-invalid': error ? (true as const) : undefined,
    'aria-describedby': error ? `${id}-error` : undefined
  });
</script>

<fieldset>
  <legend>{legend}</legend>
  <div class="fields">
    <Field id="{id}-date" label={dateLabel}>
      {#snippet control(attributes)}
        <input
          type="date"
          name={dateName}
          {...attributes}
          {...state}
          bind:value={() => shown(date), (entered) => (date = entered ?? '')}
        />
      {/snippet}
    </Field>
    <Field id="{id}-time" label={timeLabel}>
      {#snippet control(attributes)}
        <input
          type="time"
          name={timeName}
          {...attributes}
          {...state}
          bind:value={() => shown(time), (entered) => (time = entered ?? '')}
        />
      {/snippet}
    </Field>
  </div>
  <FieldError id="{id}-error" {error} />
</fieldset>

<style>
  legend {
    padding: 0;
    margin-block-end: var(--space-2);
    font-weight: var(--weight-heading);
  }

  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--column-field)), 1fr));
    gap: var(--space-3);
  }

  .fields:not(:last-child) {
    margin-block-end: var(--space-2);
  }
</style>
