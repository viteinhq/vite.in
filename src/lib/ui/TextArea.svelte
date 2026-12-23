<script lang="ts">
  import type { HTMLTextareaAttributes } from 'svelte/elements';
  import { earlyValue, keepEarlyInput } from './early-value.ts';
  import Field from './Field.svelte';

  interface Props extends Omit<HTMLTextareaAttributes, 'id'> {
    label: string;
    hint?: string;
    error?: string;
    value?: string;
  }
  let { label, hint, error, value = $bindable(''), ...rest }: Props = $props();
  const id = $props.id();
  keepEarlyInput(id);
  value = earlyValue(id) ?? value;
</script>

<Field {id} {label} {hint} {error}>
  {#snippet control(attributes)}
    <textarea rows="4" {...rest} {...attributes} bind:value></textarea>
  {/snippet}
</Field>

<style>
  textarea {
    display: block;
    resize: vertical;
  }
</style>
