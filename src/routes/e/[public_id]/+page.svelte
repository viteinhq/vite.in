<script lang="ts">
  import EventInvitation from '#lib/EventInvitation.svelte';
  import { m } from '#lib/paraglide/messages.js';
  import Notice from '#lib/ui/Notice.svelte';
  import type { PageProps } from './$types';
  import ResponseForm from './ResponseForm.svelte';

  let { data, form }: PageProps = $props();
</script>

<svelte:head>
  <title>{data.facts.title}</title>
</svelte:head>

<main>
  <EventInvitation facts={data.facts} design={data.design} locale={data.locale}>
    {#if data.open && !data.full}
      {#if form?.used}
        <Notice focused>{m.response_used()}</Notice>
      {/if}
      <ResponseForm
        values={form?.values}
        problems={form?.problems}
        maxCompanions={data.maxCompanions}
        submitLabel={m.response_send()}
      >
        <input type="hidden" name="token" value={form?.token ?? data.token} />
      </ResponseForm>
    {:else}
      <!-- Only after a form, the guest does not expect it. -->
      <Notice focused={form !== null}>{data.open ? m.response_full() : m.response_closed()}</Notice>
    {/if}
  </EventInvitation>
</main>
