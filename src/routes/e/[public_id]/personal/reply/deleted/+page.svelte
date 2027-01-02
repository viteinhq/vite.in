<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import Page from '#lib/ui/Page.svelte';
</script>

<svelte:head>
  <title>{m.response_deleted_title()}</title>
</svelte:head>

<Page>
  <h1>{m.response_deleted_title()}</h1>
  <p>{m.personal_deleted_text()}</p>
  <a
    class="standalone"
    href={resolve('/e/[public_id]/personal', { public_id: page.params.public_id ?? '' })}
  >
    {m.response_deleted_back()}
  </a>
</Page>
