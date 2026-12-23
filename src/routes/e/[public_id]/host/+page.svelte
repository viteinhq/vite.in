<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { RESPONSE_LABELS } from '#lib/response.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.host_title()}</title>
</svelte:head>

<main>
  <h1>{data.title}</h1>
  <h2>{m.host_responses()}</h2>
  {#if data.responses.length > 0}
    <dl>
      {#each data.responses as { guestName, status, note }, index (index)}
        <div>
          <dt>{guestName}</dt>
          <dd>{RESPONSE_LABELS[status]()}</dd>
          {#if note}<dd>{note}</dd>{/if}
        </div>
      {/each}
    </dl>
  {:else}
    <p>{m.host_no_responses()}</p>
  {/if}
</main>
