<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { householdLabel } from '#lib/expected-text.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import ListRow from '#lib/ui/ListRow.svelte';
  import Page from '#lib/ui/Page.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.assign_certain_title()}</title>
</svelte:head>

<Page>
  <h1>{m.assign_certain_title()}</h1>
  {#if data.certain.length > 0}
    <p>{m.assign_certain_text()}</p>
    <form method="POST" autocomplete="off">
      <input type="hidden" name="pairs" value={data.pairs} />
      <Button>{m.assign_certain_save()}</Button>
    </form>
    <ul role="list">
      {#each data.certain as { id, guestName, people } (id)}
        <ListRow title={guestName} detail={m.assign_done({ names: householdLabel(people) })} />
      {/each}
    </ul>
  {:else}
    <p>{m.assign_certain_none()}</p>
  {/if}
  <a
    class="standalone"
    href={resolve('/e/[public_id]/host/guests', { public_id: page.params.public_id ?? '' })}
  >
    {m.guests_back()}
  </a>
</Page>

<style>
  ul {
    border-block-start: var(--border) solid var(--color-line);
  }
</style>
