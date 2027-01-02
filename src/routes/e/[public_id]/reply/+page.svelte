<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Calendar from '../Calendar.svelte';
  import Confirm from '../Confirm.svelte';
  import DateMoved from '../DateMoved.svelte';
  import Facts from '../Facts.svelte';
  import LinkToKeep from '../LinkToKeep.svelte';
  import ResponseForm from '../ResponseForm.svelte';
  import ResponseRow from '../ResponseRow.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });
  /** A form that needs a correction is still about what the guest has seen first. */
  const state = $derived(form && !form.outdated ? (form.state ?? '') : data.state);
  /** The question about a new date offers the calendar itself. */
  const asksForDate = $derived(
    data.asks !== undefined && data.outdated && !(form?.moved && data.open)
  );
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.response_own()}</title>
</svelte:head>

<Page>
  <h1>{data.facts.title}</h1>
  <p>{m.invitation_from({ host: data.facts.hostName })}</p>
  <Facts facts={data.facts} />
  <h2>{m.response_own()}</h2>
  {#if form?.moved && data.open}
    <DateMoved when={data.facts.when} />
  {:else if data.asks}
    <Confirm
      id={data.id}
      status={data.response.status}
      reason={data.asks}
      outdated={data.outdated}
      dateState={data.dateState}
      changes={false}
    />
  {/if}
  {#if form?.outdated && data.open}
    <Notice variant="error" focused>{m.response_stale()}</Notice>
  {/if}
  <ul role="list">
    <ResponseRow response={data.response} questions={data.questions} />
  </ul>
  {#if data.confirmed}
    <p>{m.confirm_done()}</p>
  {/if}
  {#if data.offersCalendar && !asksForDate}
    <!-- After a form for the date before, nothing else says that an earlier entry is outdated. -->
    <Calendar cancelled={data.cancelled} outdated={data.outdated && !data.cancelled} button />
  {/if}
  {#if data.changedByHost}
    <p>{m.response_changed_by_host()}</p>
  {/if}
  <LinkToKeep title={m.response_link()} text={m.response_link_text()} address={data.link} />
  {#if data.open}
    {#if data.paused}
      <Notice>{m.response_paused_own()}</Notice>
    {/if}
    <ResponseForm
      values={form?.values ?? data.values}
      problems={form?.problems}
      rejected={form !== null && !form.outdated && !form.moved}
      choices={data.choices}
      maxCompanions={data.maxCompanions}
      questions={data.questions}
      submitLabel={m.response_change()}
      shared={data.shared}
      changes
    >
      <input type="hidden" name="id" value={data.id} />
      <input type="hidden" name="state" value={state} />
      <input type="hidden" name="date_state" value={form?.dateOf ?? data.dateState} />
    </ResponseForm>
    {#if !data.full && !data.paused && data.openReplies}
      <a class="standalone" href={resolve('/e/[public_id]', params)}>
        {m.response_another()}
      </a>
    {/if}
  {:else}
    <!-- Only after a form, the guest does not expect it. -->
    <Notice focused={form !== null}>
      {data.cancelled ? m.response_cancelled() : m.response_closed()}
    </Notice>
  {/if}
  <p>{m.response_deletion({ date: data.facts.keptUntil ?? '' })}</p>
  <a class="standalone" href={resolve('/e/[public_id]/reply/delete', params)}>
    {m.response_delete()}
  </a>
</Page>
