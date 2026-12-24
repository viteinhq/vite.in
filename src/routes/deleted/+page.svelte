<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import Page from '#lib/ui/Page.svelte';
</script>

<svelte:head>
  <title>{m.deleted_title()}</title>
</svelte:head>

<!-- The host arrives here after the deletion. The address and the page name no event. -->
<Page>
  <h1>{m.deleted_title()}</h1>
  <p>{m.deleted_text()}</p>
</Page>
