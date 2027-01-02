<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Confirm from '../../../Confirm.svelte';
  import Facts from '../../../Facts.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.confirm_title()}</title>
</svelte:head>

<Page>
  <h1>{data.facts.title}</h1>
  {#if !data.isPossible}
    <!-- Only after a form, the guest does not expect it. -->
    <Notice focused={form !== null}>
      {data.cancelled ? m.response_cancelled() : m.response_closed()}
    </Notice>
  {:else if form?.reason === 'moved'}
    <Notice variant="error" focused>{m.confirm_outdated()}</Notice>
  {/if}
  <Facts facts={data.facts} />
  {#if data.isPossible}
    <Confirm
      id={data.id}
      status={data.status}
      reason={data.reason}
      outdated={data.outdated}
      dateState={data.dateState}
      personal
    />
  {:else}
    <a
      class="standalone"
      href={resolve('/e/[public_id]/personal/reply', { public_id: page.params.public_id ?? '' })}
    >
      {m.response_show()}
    </a>
  {/if}
</Page>
