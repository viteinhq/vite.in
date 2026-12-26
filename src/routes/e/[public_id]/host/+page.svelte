<script lang="ts">
  import { enhance } from '$app/forms';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Facts from '../Facts.svelte';
  import type { PageProps } from './$types';
  import Deadline from './Deadline.svelte';
  import Numbers from './Numbers.svelte';
  import OwnLink from './OwnLink.svelte';
  import Share from './Share.svelte';

  let { data, form }: PageProps = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });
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
  <Share
    invitation={data.invitation}
    message={data.message}
    locale={data.invitationLocale}
    token={data.token}
    hasPreview={data.hasPreview}
    canRetry={data.canRetry}
  />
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
    <Deadline deadline={data.deadline} />
    {#if data.open}
      <!-- With scripts, the page stays, and with it a message that the host has changed. -->
      <form method="POST" use:enhance action={data.paused ? '?/reopen' : '?/close'}>
        <Button variant="secondary">{data.paused ? m.host_reopen() : m.host_close()}</Button>
      </form>
    {/if}
  </div>
  <Numbers people={data.people} />
  {#if data.responses.all === 0}
    <p>{m.host_no_responses()}</p>
  {/if}
  <div>
    <Button href={resolve('/e/[public_id]/host/guests', params)}>{m.guests_open()}</Button>
  </div>
  <OwnLink address={data.link} title={data.facts.title} />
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
