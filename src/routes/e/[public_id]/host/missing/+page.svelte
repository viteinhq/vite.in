<script lang="ts">
  import { tick } from 'svelte';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import KeyFigure from '#lib/ui/KeyFigure.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Deadline from '../Deadline.svelte';
  import Message from '../Message.svelte';
  import type { PageProps, SubmitFunction } from './$types';
  import Group from './Group.svelte';

  let { data, form }: PageProps = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });
  const path = $derived(resolve('/e/[public_id]/host/missing', params));

  const { invitation, invitationLocale, token, silenceIsNo, isReinstated } = $derived(data);
  /** What the host has made of the texts. Stays when a filter leaves out a group. */
  const changed = $state<Partial<Record<(typeof data.groups)[number]['group'], string>>>({});

  const filters = $derived([
    { value: undefined, label: m.missing_filter_all({ count: data.counts.all }) },
    { value: 'no', label: m.missing_filter_no({ count: data.counts.no }) },
    { value: 'yes', label: m.missing_filter_yes({ count: data.counts.yes }) }
  ]);
  const isFilterEmpty = $derived(data.filter !== undefined && data.counts[data.filter] === 0);
  const about = $derived(
    !data.hasList
      ? m.missing_most_responses()
      : data.silenceIsNo
        ? m.missing_most_silence()
        : m.missing_most_list()
  );

  /** No answer of the app has arrived for the last form. */
  let isLost = $state(false);
  let isSending = $state(false);
  let area: HTMLElement;

  /** With scripts, the page stays, and with it the texts that the host has changed. */
  const mark: SubmitFunction = ({ cancel }) => {
    if (isSending) {
      cancel();
      return;
    }
    isSending = true;
    return async ({ formElement, result, update }) => {
      // An error of the app has a status of its own.
      isLost = result.type === 'error' && result.status === undefined;
      isSending = false;
      if (result.type === 'redirect') formElement.reset();
      // A failure can mean that the page no longer shows how things are.
      if (!isLost) await update({ refreshAll: result.type === 'failure' });
      await tick();
      area?.querySelector<HTMLElement>('.notice[tabindex]')?.focus();
    };
  };
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.missing_title()}</title>
</svelte:head>

<Page>
  <h1>{m.missing_title()}</h1>
  <div class="notices" bind:this={area}>
    {#if isLost}
      <Notice variant="error" focused>{m.host_connection()}</Notice>
    {:else if form?.problem === 'missing'}
      <Notice variant="error" focused>{m.missing_choose()}</Notice>
    {:else if form?.problem === 'closed'}
      <Notice variant="error" focused>{m.missing_refused()}</Notice>
    {:else if data.done === 'reminded_some'}
      <Notice focused>{m.missing_marked_some()}</Notice>
    {:else if data.done}
      <Notice variant="success" focused>{m.missing_marked()}</Notice>
    {/if}
    {#if !data.canRemind}
      <Notice>{data.isCancelled ? m.missing_cancelled() : m.missing_started()}</Notice>
    {/if}
  </div>

  <KeyFigure
    figure={data.sure}
    label={m.missing_sure({ count: data.sure })}
    others={[{ figure: data.most, label: m.missing_most() }]}
  />
  <div>
    <p>{about}</p>
    {#if !data.isCancelled}<Deadline deadline={data.deadline} />{/if}
  </div>

  {#if !data.hasList}
    <p>{data.canExpect ? m.missing_no_list() : m.missing_no_list_over()}</p>
    {#if data.canExpect}
      <div>
        <Button href={resolve('/e/[public_id]/host/expected', params)}>
          {m.missing_no_list_link()}
        </Button>
      </div>
    {/if}
  {:else if data.hasEverybodyResponded}
    <p>
      <strong>{data.counts.all === 0 ? m.missing_none() : m.missing_none_undecided()}</strong>
    </p>
  {/if}

  {#if data.forGroup !== undefined}
    <section>
      <h2>{m.missing_group()}</h2>
      <p>{m.missing_group_text()}</p>
      <Message
        label={m.missing_group_message()}
        invitation={data.invitation}
        message={data.forGroup}
        locale={data.invitationLocale}
        token={data.token}
        canBeCopied
        rows={12}
      />
    </section>
  {/if}

  {#if data.counts.all > 0 && (data.canRemind || data.counts.yes > 0)}
    <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
    <nav aria-label={m.missing_filter()}>
      <ul role="list">
        {#each filters as { value, label } (label)}
          <li>
            <a
              class="filter"
              href={value ? `${path}?reminded=${value}` : path}
              aria-current={value === data.filter ? 'page' : undefined}
            >
              {label}
            </a>
          </li>
        {/each}
      </ul>
    </nav>
    <!-- eslint-enable svelte/no-navigation-without-resolve -->
    {#if isFilterEmpty}<p>{m.missing_filter_none()}</p>{/if}
  {/if}

  {#each data.groups as group (group.group)}
    {#if group.households.length + group.loose.length > 0}
      <Group
        {...group}
        {...{ invitation, invitationLocale, token, silenceIsNo, isReinstated, mark, isSending }}
        isClosed={data.canRemind && group.text === undefined}
        bind:changed={changed[group.group]}
      />
    {/if}
  {/each}
  <a class="standalone" href={resolve('/e/[public_id]/host', params)}>{m.edit_back()}</a>
</Page>

<style>
  section,
  .notices {
    display: grid;
    gap: var(--space-3);
  }

  .notices:empty {
    display: none;
  }

  nav ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .filter {
    display: inline-flex;
    align-items: center;
    min-block-size: var(--target);
    padding: var(--space-1) var(--space-3);
    border: var(--border-strong) solid var(--color-text);
    color: var(--color-text);
    text-decoration: none;
  }

  .filter:hover {
    text-decoration: underline;
    text-decoration-thickness: var(--border-strong);
  }

  .filter[aria-current] {
    background: var(--color-text);
    color: var(--color-bg);
  }
</style>
