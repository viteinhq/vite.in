<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';

  /** Offers the event as a file for the calendar. The invitation itself does it next to the date. */
  interface Props {
    /** An earlier entry of the guest has another date. */
    outdated?: boolean;
    cancelled?: boolean;
    /** Not where another button matters more. */
    button?: boolean;
  }
  let { outdated = false, cancelled = false, button = false }: Props = $props();
  const href = $derived(
    resolve('/e/[public_id]/calendar.ics', { public_id: page.params.public_id ?? '' })
  );
  const label = $derived(
    cancelled ? m.calendar_add_cancelled() : outdated ? m.calendar_add_new() : m.calendar_add()
  );
</script>

<div>
  {#if outdated}<p>{m.calendar_outdated()}</p>{/if}
  {#if button}
    <Button variant="secondary" {href}>{label}</Button>
  {:else}
    <a class="standalone" {href} data-sveltekit-reload>{label}</a>
  {/if}
</div>

<style>
  div {
    display: grid;
    gap: var(--space-3);
    justify-items: start;
  }
</style>
