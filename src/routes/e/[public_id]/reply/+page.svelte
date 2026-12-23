<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { RESPONSE_LABELS } from '#lib/response.ts';
  import ListRow from '#lib/ui/ListRow.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import ResponseForm from '../ResponseForm.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const { name, note, status } = $derived(data.values);
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.response_own()}</title>
</svelte:head>

<h1>{data.title}</h1>
<h2>{m.response_own()}</h2>
<ul role="list">
  <ListRow title={name} detail={note} status={RESPONSE_LABELS[status]()} />
</ul>
{#if data.open}
  <ResponseForm
    values={form?.values ?? data.values}
    problems={form?.problems}
    submitLabel={m.response_change()}
    changes
  >
    <input type="hidden" name="id" value={data.id} />
  </ResponseForm>
{:else}
  <!-- Only after a form, the guest does not expect it. -->
  <Notice focused={form !== null}>{m.response_closed()}</Notice>
{/if}
