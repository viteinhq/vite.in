<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import DateMoved from '../../../DateMoved.svelte';
  import GuestForm from '../GuestForm.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head>
  <title>{m.guest_add()}</title>
</svelte:head>

<Page>
  <h1>{m.guest_add()}</h1>
  {#if data.cancelled}
    <!-- Only after a form, the host does not expect it. -->
    <Notice focused={form !== null}>{m.guests_cancelled()}</Notice>
  {:else}
    {#if form?.reason === 'full'}
      <Notice variant="error" focused>{m.guest_full()}</Notice>
    {:else if form?.reason === 'different'}
      <Notice focused>{m.guest_used()}</Notice>
    {:else if form?.reason === 'moved'}
      <DateMoved when={data.when} host />
    {/if}
    <p>{m.guest_add_intro()}</p>
    <GuestForm values={form?.values} problems={form?.problems} submitLabel={m.guest_add()}>
      <input type="hidden" name="key" value={form?.key ?? data.key} />
      <input type="hidden" name="date_state" value={form?.dateOf ?? data.dateState} />
    </GuestForm>
  {/if}
  <a
    class="standalone"
    href={resolve('/e/[public_id]/host/guests', { public_id: page.params.public_id ?? '' })}
  >
    {m.guests_back()}
  </a>
</Page>
