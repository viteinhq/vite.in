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
  <title>{m.delete_title()}</title>
</svelte:head>

<Page>
  <h1>{m.delete_title()}</h1>
  <p>
    <strong>{data.title}</strong><br />
    {m.response_count({ count: data.responses })}
  </p>
  <p>{m.delete_text()}</p>
  <form method="POST">
    <Button variant="danger">{m.host_delete()}</Button>
  </form>
  <a
    class="standalone"
    href={resolve('/e/[public_id]/host', { public_id: page.params.public_id ?? '' })}
  >
    {m.delete_cancel()}
  </a>
</Page>
