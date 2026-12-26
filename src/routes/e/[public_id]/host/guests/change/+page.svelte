<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import DateMoved from '../../../DateMoved.svelte';
  import ResponseRow from '../../../ResponseRow.svelte';
  import GuestForm from '../GuestForm.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });
  const isOutdated = $derived(form?.reason === 'outdated');
  /** A form that needs a correction is still about what the host has seen first. */
  const state = $derived(form && !isOutdated ? (form.state ?? '') : data.state);
  const { guest } = $derived(data);
  const loses = $derived(
    guest.companionAdults + guest.companionChildren + Object.keys(guest.answers).length > 0
  );
</script>

<svelte:head>
  <title>{m.guest_change()}</title>
</svelte:head>

<Page>
  <h1>{m.guest_change()}</h1>
  {#if data.cancelled}
    <!-- Only after a form, the host does not expect it. -->
    <Notice focused={form !== null}>{m.guests_cancelled()}</Notice>
  {:else if isOutdated}
    <Notice variant="error" focused>{m.guest_change_stale()}</Notice>
  {:else if form?.reason === 'moved'}
    <DateMoved when={data.when} host />
  {:else}
    <p>{guest.addedByHost ? m.guest_change_intro_own() : m.guest_change_intro()}</p>
  {/if}
  <ul role="list">
    <!-- Nobody has asked somebody who does not come. -->
    <ResponseRow
      response={guest}
      questions={data.questions}
      complete={guest.status !== 'no' && !guest.addedByHost}
    />
  </ul>
  {#if !data.cancelled}
    <GuestForm
      values={form?.values ?? data.values}
      problems={form?.problems}
      changes
      {loses}
      submitLabel={m.guest_change_save()}
    >
      <input type="hidden" name="state" value={state} />
      <input type="hidden" name="date_state" value={form?.dateOf ?? data.dateState} />
    </GuestForm>
  {/if}
  <!-- eslint-disable svelte/no-navigation-without-resolve -- the ID follows the resolved address -->
  <a class="standalone" href="{resolve('/e/[public_id]/host/guests/remove', params)}?id={data.id}">
    {m.guest_remove()}
  </a>
  <!-- eslint-enable svelte/no-navigation-without-resolve -->
  <a class="standalone" href={resolve('/e/[public_id]/host/guests', params)}>{m.guests_back()}</a>
</Page>
