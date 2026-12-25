<script lang="ts">
  import { untrack } from 'svelte';
  import { browser } from '$app/env';
  import Field from './Field.svelte';

  /** A day without a time. */
  interface Props {
    label: string;
    name: string;
    /** Such as `2027-06-12`. */
    value?: string;
    hint?: string;
    error?: string;
    disabled?: boolean;
    autofocus?: boolean;
  }
  let { label, name, value = $bindable(''), hint, error, disabled, autofocus }: Props = $props();
  const id = $props.id();
  // Keeps a date that is only half entered when the scripts arrive, see `DateTimeField.svelte`.
  const given = untrack(() => value || undefined);
</script>

<Field {id} {label} {hint} {error}>
  {#snippet control(attributes)}
    <!-- svelte-ignore a11y_autofocus -->
    <input
      type="date"
      {name}
      {...attributes}
      {disabled}
      {autofocus}
      defaultValue={given}
      bind:value={
        () => (browser ? value : value || undefined), (entered) => (value = entered ?? '')
      }
    />
  {/snippet}
</Field>
