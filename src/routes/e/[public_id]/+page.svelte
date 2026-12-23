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
    {#if form?.used}
      <!-- It explains why the form is here again, so the page begins there also for screen readers. -->
      <!-- svelte-ignore a11y_autofocus -->
      <p role="alert" tabindex="-1" autofocus>{m.response_used()}</p>
    {/if}
    <ResponseForm values={form?.values} problems={form?.problems} submitLabel={m.response_send()}>
      <input type="hidden" name="token" value={form?.token ?? data.token} />
    </ResponseForm>
  {:else}
    <p>{m.response_closed()}</p>
  {/if}
</main>
