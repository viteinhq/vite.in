<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { RESPONSE_LABELS } from '#lib/response.ts';
  import ResponseForm from '../ResponseForm.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.response_own()}</title>
</svelte:head>

<main>
  <h1>{data.title}</h1>
  <h2>{m.response_own()}</h2>
  <dl>
    <dt>{data.values.name}</dt>
    <dd>{RESPONSE_LABELS[data.values.status]()}</dd>
    {#if data.values.note}<dd>{data.values.note}</dd>{/if}
  </dl>
  {#if data.open}
    <ResponseForm
      values={form?.values ?? data.values}
      problems={form?.problems}
      submitLabel={m.response_change()}
      changes
    >
      <input type="hidden" name="id" value={form?.id ?? data.id} />
    </ResponseForm>
  {:else}
    <p>{m.response_closed()}</p>
  {/if}
</main>
