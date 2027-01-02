<script lang="ts">
  import { browser } from '$app/env';
  import OperatorContact from '#lib/OperatorContact.svelte';
  import type { Operator } from '#lib/operator.ts';
  import { m } from '#lib/paraglide/messages.js';
  import TextField from '#lib/ui/TextField.svelte';

  /** Asks for the access code. It is never part of a page, so the field is always empty at first. */
  interface Props {
    problem: 'wrong' | 'empty' | 'locked' | undefined;
    /** For how many minutes nobody can enter the code. */
    wait: number;
    operator: Operator | undefined;
    /** Everything else in the form has come back with the field. */
    kept?: boolean;
  }
  let { problem, wait, operator, kept = false }: Props = $props();

  const error = $derived.by(() => {
    if (problem === 'locked' || wait > 0) return m.code_locked({ count: Math.max(wait, 1) });
    if (problem === 'wrong') return m.code_wrong();
    if (problem === 'empty') return kept ? m.code_needed() : m.code_missing();
    return undefined;
  });
</script>

{#if operator}
  <div class="contact">
    <p>{m.code_from({ name: operator.name })}</p>
    <OperatorContact {operator} />
  </div>
{/if}
<!-- Hidden like a password, so that browsers do not bring it back with the rest of a page either. -->
<TextField
  type="password"
  label={m.code_label()}
  hint={kept ? m.code_kept() : undefined}
  name="code"
  {error}
  required
  autocomplete="off"
  autofocus={problem !== undefined && !browser}
/>

<style>
  .contact {
    display: grid;
  }
</style>
