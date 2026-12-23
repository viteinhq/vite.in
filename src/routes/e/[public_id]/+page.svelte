<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import type { PageProps } from './$types';
  import ResponseForm from './ResponseForm.svelte';

  let { data, form }: PageProps = $props();
</script>

<svelte:head>
  <title>{data.title}</title>
</svelte:head>

<main>
  <h1>{data.title}</h1>
  <p>{m.invitation_from({ host: data.hostName })}</p>
  {#if data.open}
    <ResponseForm values={form?.values} problems={form?.problems} submitLabel={m.response_send()}>
      <input type="hidden" name="token" value={form?.token ?? data.token} />
    </ResponseForm>
  {:else}
    <p>{m.response_closed()}</p>
  {/if}
</main>
