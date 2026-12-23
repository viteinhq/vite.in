<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { RESPONSE_LABELS } from '#lib/response.ts';
  import ListRow from '#lib/ui/ListRow.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.host_title()}</title>
</svelte:head>

<h1>{data.title}</h1>
<h2>{m.host_responses()}</h2>
{#if data.responses.length > 0}
  <ul role="list">
    {#each data.responses as { guestName, status, note }, index (index)}
      <ListRow title={guestName} detail={note ?? undefined} status={RESPONSE_LABELS[status]()} />
    {/each}
  </ul>
{:else}
  <p>{m.host_no_responses()}</p>
{/if}
