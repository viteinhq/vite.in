<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import type { Reason } from '#lib/confirmation.ts';
  import { m } from '#lib/paraglide/messages.js';
  import type { ResponseStatus } from '#lib/response-rules.ts';
  import { RESPONSE_LABELS } from '#lib/response.ts';
  import Button from '#lib/ui/Button.svelte';
  import Calendar from './Calendar.svelte';

  /** Asks a guest who has responded before the date has changed. */
  interface Props {
    /** The response that this is about. */
    id: string;
    status: ResponseStatus;
    reason?: Reason;
    /** The guest has agreed to another date before. */
    outdated: boolean;
    dateState: string;
    /** Also leads to the page where the guest can change the response. */
    changes?: boolean;
  }
  let { id, status, reason = 'moved', outdated, dateState, changes = true }: Props = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });
  const label = $derived(RESPONSE_LABELS[status]());
</script>

<section>
  <h2>{reason === 'reinstated' ? m.confirm_reinstated() : m.confirm_moved()}</h2>
  <p>{m.confirm_answer({ status: label })}</p>
  <!-- A plain form on purpose. Only sending it confirms something, opening the page does not. -->
  <form method="POST" action={resolve('/e/[public_id]/reply/confirm', params)} autocomplete="off">
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="date_state" value={dateState} />
    <Button>{m.confirm_button({ status: label })}</Button>
  </form>
  {#if changes}
    <a class="standalone" href={resolve('/e/[public_id]/reply', params)}>{m.confirm_change()}</a>
  {/if}
  {#if outdated}<Calendar outdated />{/if}
</section>

<style>
  section {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-4);
    border: var(--border-strong) solid var(--color-text);
  }
</style>
