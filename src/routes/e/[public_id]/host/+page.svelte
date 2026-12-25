<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import { peopleText } from '#lib/response.ts';
  import Button from '#lib/ui/Button.svelte';
  import KeyFigure from '#lib/ui/KeyFigure.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Facts from '../Facts.svelte';
  import LinkToKeep from '../LinkToKeep.svelte';
  import ResponseRow from '../ResponseRow.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });
  const { yes, maybe, no } = $derived(data.totals);
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.host_title()}</title>
</svelte:head>

<Page>
  <h1>{data.facts.title}</h1>
  <Facts facts={data.facts} />
  {#if data.editable}
    <a class="standalone" href={resolve('/e/[public_id]/host/edit', params)} data-sveltekit-reload>
      {m.edit_title()}
    </a>
    <a class="standalone" href={resolve('/e/[public_id]/host/questions', params)}>
      {m.questions_title()}
    </a>
  {/if}
  {#if data.hasImagePage}
    <a class="standalone" href={resolve('/e/[public_id]/host/image', params)}>{m.image_title()}</a>
  {/if}
  <LinkToKeep
    title={m.host_invitation_link()}
    text={m.host_invitation_link_text()}
    address={data.invitation}
  />
  <LinkToKeep title={m.host_link()} text={m.host_link_text()} address={data.link} />
  <h2>{m.host_responses()}</h2>
  <div class="state">
    {#if form?.ended && !data.open}
      <Notice focused>{m.host_ended()}</Notice>
    {:else}
      <!-- After closing or opening, the address leads here. `tabindex` lets the line take the focus. -->
      <p id="state" tabindex="-1">
        {data.open ? (data.paused ? m.host_closed() : m.host_open()) : m.host_ended()}
      </p>
    {/if}
    <p>
      {#if data.deadline}
        {m.host_deadline({ date: data.deadline.date })}
        {data.deadline.silenceIsNo ? m.host_silence_no() : m.host_silence_open()}
      {:else}
        {m.host_no_deadline()}
      {/if}
    </p>
    {#if data.open}
      <form method="POST" action={data.paused ? '?/reopen' : '?/close'}>
        <Button variant="secondary">{data.paused ? m.host_reopen() : m.host_close()}</Button>
      </form>
    {/if}
  </div>
  {#if data.responses.length > 0}
    <KeyFigure
      figure={yes.adults + yes.children}
      label={m.host_coming()}
      detail={peopleText(yes)}
      others={[
        {
          figure: maybe.adults + maybe.children,
          label: m.host_maybe({ people: peopleText(maybe) })
        },
        { figure: no, label: m.host_declined() }
      ]}
    />
    <ul role="list">
      {#each data.responses as response, index (index)}
        <ResponseRow {response} questions={data.questions} />
      {/each}
    </ul>
  {:else}
    <p>{m.host_no_responses()}</p>
  {/if}
  <p>{m.event_deletion({ date: data.facts.keptUntil ?? '' })}</p>
  <a class="standalone" href={resolve('/e/[public_id]/host/delete', params)}>
    {m.host_delete()}
  </a>
</Page>

<style>
  .state {
    display: grid;
    gap: var(--space-2);
  }

  /* Leaves room for the heading above. */
  #state {
    scroll-margin-block-start: calc(2 * var(--space-12));
  }

  form {
    margin-block-start: var(--space-2);
  }
</style>
