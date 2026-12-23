<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';
  import { keepEarlyInput } from './early-value.ts';
  import Field from './Field.svelte';

  interface Props extends Omit<HTMLInputAttributes, 'id'> {
    label: string;
    hint?: string;
    error?: string;
    value?: string;
  }
  let { label, hint, error, value = $bindable(''), ...rest }: Props = $props();
  const id = $props.id();
  keepEarlyInput(id);
</script>

<Field {id} {label} {hint} {error}>
  {#snippet control(attributes)}
    <input type="text" {...rest} {...attributes} bind:value />
  {/snippet}
</Field>
