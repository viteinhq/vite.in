<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import EventInvitation from '#lib/EventInvitation.svelte';
  import { m } from '#lib/paraglide/messages.js';
  import Notice from '#lib/ui/Notice.svelte';
  import type { PageProps } from './$types';
  import Confirm from './Confirm.svelte';
  import DateMoved from './DateMoved.svelte';
  import ResponseForm from './ResponseForm.svelte';

  let { data, form }: PageProps = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });
  const isOpen = $derived(data.open && !data.paused && !data.full);
  const whyNot = $derived(
    data.cancelled
      ? m.response_cancelled
      : !data.open
        ? m.response_closed
        : data.paused
          ? m.response_paused
          : m.response_full
  );
</script>

<svelte:head>
  <title>{data.facts.title}</title>
  <!-- Chats read this, and everybody in the chat sees it. -->
  <meta property="og:title" content={data.preview.title} />
  <meta property="og:description" content={data.preview.description} />
  <meta property="og:url" content={data.preview.url} />
  <meta property="og:image" content={data.preview.image} />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
</svelte:head>

<main>
  <EventInvitation
    facts={data.facts}
    design={data.design}
    picture={data.picture}
    locale={data.locale}
    news={data.news}
    calendar={data.offersCalendar
      ? { href: resolve('/e/[public_id]/calendar.ics', params) }
      : undefined}
    open={isOpen}
  >
    {#if data.unconfirmed}
      <Confirm {...data.unconfirmed} dateState={data.dateState} />
    {/if}
    {#if data.responded}
      <p class="own">
        {m.response_exists()}
        <a class="standalone" href={resolve('/e/[public_id]/reply', params)}>{m.response_show()}</a>
        <a class="standalone" href={resolve('/e/[public_id]/reply/delete', params)}>
          {m.response_delete()}
        </a>
      </p>
    {/if}
    {#if isOpen}
      {#if form?.used}
        <Notice focused>{m.response_used()}</Notice>
      {:else if form?.moved}
        <DateMoved when={data.facts.when} />
      {/if}
      <ResponseForm
        values={form?.values}
        problems={form?.problems}
        rejected={form !== null && !form.used && !form.moved}
        choices={data.choices}
        maxCompanions={data.maxCompanions}
        questions={data.questions}
        submitLabel={m.response_send()}
      >
        <input type="hidden" name="token" value={form?.token ?? data.token} />
        <input type="hidden" name="date_state" value={form?.dateOf ?? data.dateState} />
      </ResponseForm>
    {:else}
      <!-- Only after a form, the guest does not expect it. -->
      <Notice focused={form !== null}>{whyNot()}</Notice>
    {/if}
  </EventInvitation>
</main>

<style>
  .own {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: var(--space-4);
    font-size: var(--text-sm);
  }
</style>
