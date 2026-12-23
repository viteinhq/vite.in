<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import Notice from '#lib/ui/Notice.svelte';
  import type { PageProps } from './$types';
  import Facts from './Facts.svelte';
  import ResponseForm from './ResponseForm.svelte';

  let { data, form }: PageProps = $props();
</script>

<svelte:head>
  <title>{data.facts.title}</title>
</svelte:head>

<h1>{data.facts.title}</h1>
<p>{m.invitation_from({ host: data.hostName })}</p>
<Facts facts={data.facts} />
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
<p>{m.response_deletion({ date: data.facts.keptUntil })}</p>
