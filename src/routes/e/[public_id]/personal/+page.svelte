<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import EventInvitation from '#lib/EventInvitation.svelte';
  import { m } from '#lib/paraglide/messages.js';
  import Notice from '#lib/ui/Notice.svelte';
  import ChatPreview from '../ChatPreview.svelte';
  import Confirm from '../Confirm.svelte';
  import DateMoved from '../DateMoved.svelte';
  import PeopleFields from '../PeopleFields.svelte';
  import ResponseForm from '../ResponseForm.svelte';
  import ResponseRow from '../ResponseRow.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });
  const isOpen = $derived(data.open && !data.paused && !data.full);
  const whyNot = $derived(
    data.cancelled
      ? m.response_cancelled
      : !data.open
        ? m.response_closed
        : data.paused
          ? m.personal_paused
          : m.personal_full
  );
  /**
   * Somebody of the household has responded since this form was opened. The form becomes one about
   * that response, whatever else there is to say about it.
   */
  const answered = $derived(form && data.own?.response && { ...data.own, ...data.own.response });
  /** The form below is about the date and the names of now. So what has changed stands above it. */
  const isMoved = $derived(form !== null && form.dateOf !== data.dateState);
  const isAltered = $derived(form !== null && form.peopleState !== data.peopleState);
  const fields = $derived({
    ...{ values: form?.values, problems: form?.problems, household: data.household },
    Offer: PeopleFields,
    ...{ choices: data.choices, maxCompanions: data.maxCompanions, questions: data.questions }
  });
</script>

<svelte:head>
  <title>{data.facts.title}</title>
</svelte:head>

<!-- Without the address, because that leads to the invitation for everybody. -->
<ChatPreview preview={data.preview} address={false} />

<main>
  <EventInvitation
    facts={data.facts}
    design={data.design}
    picture={data.picture}
    locale={data.locale}
    news={data.news}
    greeting={m.personal_greeting({ names: data.names })}
    calendar={data.offersCalendar
      ? { href: resolve('/e/[public_id]/calendar.ics', params) }
      : undefined}
    open={isOpen && !data.own}
  >
    {#if data.unconfirmed && !answered}
      <Confirm {...data.unconfirmed} dateState={data.dateState} personal />
    {/if}
    {#if data.own}
      {#if answered}
        {#if data.open}
          <Notice variant="error" focused>{m.personal_answered()}</Notice>
          {#if isMoved}<DateMoved when={data.facts.when} focused={false} />{/if}
          {#if isAltered}<Notice variant="error">{m.personal_altered()}</Notice>{/if}
        {/if}
        <!-- What the form below would replace. -->
        <h2>{m.personal_response()}</h2>
        <ul role="list">
          <ResponseRow response={answered} questions={data.questions} />
        </ul>
        {#if answered.changedByHost}<p>{m.response_changed_by_host()}</p>{/if}
      {/if}
      <p class="own">
        {m.personal_responded()}
        <a class="standalone" href={resolve('/e/[public_id]/personal/reply', params)}>
          {m.response_show()}
        </a>
        <a class="standalone" href={resolve('/e/[public_id]/personal/reply/delete', params)}>
          {m.response_delete()}
        </a>
      </p>
    {:else if data.hasOther}
      <p>{m.personal_other()}</p>
    {/if}
    {#if answered && data.open}
      {#if data.paused}<Notice>{m.response_paused_own()}</Notice>{/if}
      <ResponseForm
        {...fields}
        action={resolve('/e/[public_id]/personal/reply', params)}
        submitLabel={m.response_change()}
        changes
      >
        <input type="hidden" name="id" value={answered.id} />
        <input type="hidden" name="state" value={answered.state} />
        <input type="hidden" name="date_state" value={data.dateState} />
        <input type="hidden" name="people_state" value={data.peopleState} />
      </ResponseForm>
    {:else if !data.own && isOpen}
      {#if form?.notice === 'used'}
        <Notice focused>{m.response_used()}</Notice>
      {:else if form?.notice === 'moved'}
        <DateMoved when={data.facts.when} />
      {:else if form?.notice === 'altered'}
        <Notice variant="error" focused>{m.personal_altered()}</Notice>
      {/if}
      <ResponseForm
        {...fields}
        rejected={form !== null && form.notice === undefined}
        submitLabel={m.response_send()}
      >
        <input type="hidden" name="token" value={form?.token ?? data.token} />
        <input type="hidden" name="date_state" value={form?.dateOf ?? data.dateState} />
        <input type="hidden" name="people_state" value={form?.peopleState ?? data.peopleState} />
      </ResponseForm>
    {:else if !data.own || (form && !data.open)}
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
