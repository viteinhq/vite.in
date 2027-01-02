<script lang="ts">
  import { tick } from 'svelte';
  import { enhance } from '$app/forms';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Facts from '../Facts.svelte';
  import type { PageProps, SubmitFunction } from './$types';
  import AfterEvent from './AfterEvent.svelte';
  import Deadline from './Deadline.svelte';
  import Numbers from './Numbers.svelte';
  import OwnLink from './OwnLink.svelte';
  import Restricted from './Restricted.svelte';
  import Share from './Share.svelte';
  import Tell from './Tell.svelte';

  let { data, form }: PageProps = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });

  /** No answer of the app has arrived for the form that closes and opens the responses. */
  let isLost = $state(false);
  let isSending = $state(false);
  /** What the page has loaded, until the app has answered that it changed. */
  let paused = $derived(data.paused);
  let area: HTMLElement;

  /** With scripts, the page stays, and with it a message that the host has changed. */
  const change: SubmitFunction = ({ cancel }) => {
    if (isSending) {
      cancel();
      return;
    }
    isSending = true;
    const wanted = !paused;
    return async ({ result, update }) => {
      // An error of the app has a status of its own. Without it, the network has failed, or
      // something in front of the app has answered.
      isLost = result.type === 'error' && result.status === undefined;
      isSending = false;
      // The new state is certain now, even when the page cannot load its data anew.
      if (result.type === 'redirect') paused = wanted;
      await tick();
      // Loading may never come to an end, so the line with the state takes the focus first.
      if (result.type === 'redirect') area?.querySelector<HTMLElement>('#state')?.focus();
      // A failure means that the page no longer shows how things are.
      if (!isLost) await update({ refreshAll: result.type === 'failure' });
      await tick();
      area?.querySelector<HTMLElement>('.notice[tabindex]')?.focus();
    };
  };
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.host_title()}</title>
</svelte:head>

<Page>
  <h1>{data.facts.title}</h1>
  {#if data.cancelled}
    <Notice>
      <p>{m.host_cancelled()}</p>
      {#if data.cancelMessage}
        <p class="about">{m.host_cancel_message()}</p>
        <p class="message">{data.cancelMessage}</p>
      {/if}
    </Notice>
    {#if data.canReinstate}
      <a class="standalone" href={resolve('/e/[public_id]/host/cancel', params)}>
        {m.reinstate_button()}
      </a>
    {/if}
  {/if}
  {#if data.isOver}
    <AfterEvent keptUntil={data.facts.keptUntil ?? ''} hasList={data.hasList} />
  {/if}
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
  <a class="standalone" href={resolve('/e/[public_id]/host/expected', params)}>
    {m.expected_title()}
  </a>
  <a class="standalone" href={resolve('/e/[public_id]/host/personal', params)}>
    {m.links_title()}
  </a>
  {#if data.restricted}<Restricted {...data.restricted} />{/if}
  {#if data.tidings}
    <Tell
      invitation={data.invitation}
      message={data.tidings}
      locale={data.invitationLocale}
      token={data.token}
    />
  {/if}
  {#if !data.cancelled}
    <Share
      invitation={data.invitation}
      message={data.message}
      locale={data.invitationLocale}
      token={data.token}
      hasPreview={data.hasPreview}
      canRetry={data.canRetry}
      viewOnly={data.restricted !== undefined}
    />
  {/if}
  <h2>{m.host_responses()}</h2>
  <div class="state" bind:this={area}>
    {#if form?.ended && !data.open}
      <Notice focused>{m.host_ended()}</Notice>
    {:else if !data.cancelled}
      <!-- After closing or opening, the address leads here. `tabindex` lets the line take the focus. -->
      <p id="state" tabindex="-1">
        {data.open ? (paused ? m.host_closed() : m.host_open()) : m.host_ended()}
      </p>
    {/if}
    {#if !data.cancelled}<Deadline deadline={data.deadline} />{/if}
    {#if data.open}
      {#if isLost}<Notice variant="error" focused>{m.host_connection()}</Notice>{/if}
      <form method="POST" use:enhance={change} action={paused ? '?/reopen' : '?/close'}>
        <Button variant="secondary" busy={isSending}>
          {paused ? m.host_reopen() : m.host_close()}
        </Button>
      </form>
    {/if}
  </div>
  <Numbers people={data.people} unconfirmed={data.unconfirmed} />
  {#if data.repeated > 0}
    <div>
      <p>{m.host_repeated({ count: data.repeated })}</p>
      <a class="standalone" href={resolve('/e/[public_id]/host/guests', params)}>
        {m.host_repeated_link()}
      </a>
    </div>
  {/if}
  {#if data.crowded.guests.length > 0}
    <div>
      <p>{m.host_crowded({ max: data.maxCompanions })}</p>
      <ul>
        {#each data.crowded.guests as { guestName, companions }, index (index)}
          <li>{m.host_crowded_one({ name: guestName, count: companions })}</li>
        {/each}
        {#if data.crowded.more > 0}
          <li>{m.host_crowded_more({ count: data.crowded.more })}</li>
        {/if}
      </ul>
    </div>
  {/if}
  {#if data.responses.all === 0}
    <p>{m.host_no_responses()}</p>
  {/if}
  <div class="ways">
    <Button href={resolve('/e/[public_id]/host/guests', params)}>{m.guests_open()}</Button>
    <Button variant="secondary" href={resolve('/e/[public_id]/host/missing', params)}>
      {m.missing_title()}
    </Button>
  </div>
  <OwnLink address={data.link} title={data.facts.title} />
  <p>{m.event_deletion({ date: data.facts.keptUntil ?? '' })}</p>
  {#if data.canCopy && !data.isOver}
    <a class="standalone" href={resolve('/e/[public_id]/host/copy', params)} data-sveltekit-reload>
      {m.copy_title()}
    </a>
  {/if}
  {#if data.canCancel}
    <a class="standalone" href={resolve('/e/[public_id]/host/cancel', params)}>
      {m.cancel_button()}
    </a>
  {/if}
  <a class="standalone" href={resolve('/e/[public_id]/host/delete', params)}>
    {m.host_delete()}
  </a>
</Page>

<style>
  .about {
    margin-block-start: var(--space-2);
    font-size: var(--text-sm);
  }

  .message {
    white-space: pre-line;
  }

  ul {
    padding-inline-start: var(--space-5);
  }

  .ways {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }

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
