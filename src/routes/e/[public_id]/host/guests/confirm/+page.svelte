<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Facts from '../../../Facts.svelte';
  import ResponseRow from '../../../ResponseRow.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head>
  <title>{m.guest_confirm_title()}</title>
</svelte:head>

<Page>
  <h1>{m.guest_confirm_title()}</h1>
  {#if !data.isPossible}
    <!-- Only after a form, the host does not expect it. -->
    <Notice focused={form !== null}>{m.guest_confirm_closed()}</Notice>
  {:else if form?.reason === 'moved'}
    <Notice variant="error" focused>{m.confirm_outdated()}</Notice>
  {/if}
  <ul role="list">
    <ResponseRow response={data.guest} />
  </ul>
  {#if data.isPossible}
    <Facts facts={data.facts} />
    <p>{m.guest_confirm_text()}</p>
    <form method="POST" autocomplete="off">
      <input type="hidden" name="date_state" value={data.dateState} />
      <Button>{m.guest_confirm_short()}</Button>
    </form>
  {/if}
  <a
    class="standalone"
    href={resolve('/e/[public_id]/host/guests', { public_id: page.params.public_id ?? '' })}
  >
    {m.guests_back()}
  </a>
</Page>
