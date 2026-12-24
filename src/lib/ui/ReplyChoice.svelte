<script lang="ts">
  import { RESPONSE_STATUS, type ResponseStatus } from '#lib/response-rules.ts';
  import { RESPONSE_LABELS } from '#lib/response.ts';
  import Choice from './Choice.svelte';

  /** Whether a guest comes. */
  interface Props {
    legend: string;
    name: string;
    /** What the guest can choose, all by default. */
    choices?: readonly ResponseStatus[];
    value?: ResponseStatus;
    error?: string;
    disabled?: boolean;
    required?: boolean;
    autofocus?: boolean;
  }
  let { choices = RESPONSE_STATUS, value = $bindable(), ...rest }: Props = $props();
  const options = $derived(
    choices.map((status) => ({ value: status, label: RESPONSE_LABELS[status]() }))
  );
</script>

<Choice {...rest} {options} large bind:value />
