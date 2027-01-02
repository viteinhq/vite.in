<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Page from '#lib/ui/Page.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head>
  <title>{m.response_delete_title()}</title>
</svelte:head>

<Page>
  <h1>{m.response_delete_title()}</h1>
  <p>
    <strong>{data.title}</strong><br />
    {data.guestName}
  </p>
  <p>{m.personal_delete_text()}</p>
  <form method="POST" autocomplete="off">
    <input type="hidden" name="id" value={data.id} />
    <Button variant="danger">{m.response_delete()}</Button>
  </form>
  <a
    class="standalone"
    href={resolve('/e/[public_id]/personal/reply', { public_id: page.params.public_id ?? '' })}
  >
    {m.delete_cancel()}
  </a>
</Page>
