<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import { peopleOf, peopleText, RESPONSE_LABELS } from '#lib/response.ts';
  import Button from '#lib/ui/Button.svelte';
  import Page from '#lib/ui/Page.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head>
  <title>{m.guest_remove_title()}</title>
</svelte:head>

<Page>
  <h1>{m.guest_remove_title()}</h1>
  <div>
    <p><strong>{data.guestName}</strong></p>
    <p>{RESPONSE_LABELS[data.status]()}</p>
    {#if data.status !== 'no'}<p>{peopleText(peopleOf(data))}</p>{/if}
  </div>
  <p>{data.addedByHost ? m.guest_remove_text_own() : m.guest_remove_text()}</p>
  <form method="POST" autocomplete="off">
    <Button variant="danger">{m.guest_remove()}</Button>
  </form>
  <a
    class="standalone"
    href={resolve('/e/[public_id]/host/guests', { public_id: page.params.public_id ?? '' })}
  >
    {m.delete_cancel()}
  </a>
</Page>
