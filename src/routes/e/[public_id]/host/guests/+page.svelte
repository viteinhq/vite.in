<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import { RESPONSE_STATUS } from '#lib/response-rules.ts';
  import { householdLabel } from '#lib/expected-text.ts';
  import { RESPONSE_LABELS } from '#lib/response.ts';
  import Button from '#lib/ui/Button.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import LinkToKeep from '../../LinkToKeep.svelte';
  import ResponseRow from '../../ResponseRow.svelte';
  import Deadline from '../Deadline.svelte';
  import Numbers from '../Numbers.svelte';
  import type { PageProps } from './$types';
  import Assignment from './Assignment.svelte';
  import Paging from './Paging.svelte';

  let { data }: PageProps = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });
  const path = $derived(resolve('/e/[public_id]/host/guests', params));

  const done = {
    added: m.guests_added,
    changed: m.guests_changed,
    confirmed: m.guests_confirmed,
    removed: m.guests_removed,
    gone: m.guests_gone,
    // Only the list of expected guests has these.
    links_ended: m.guests_changed,
    links_ended_elsewhere: m.guests_changed,
    links_ended_only: m.guests_changed,
    assigned: m.guests_assigned,
    assigned_some: m.guests_assigned_some,
    unassigned: m.guests_unassigned,
    not_listed: m.guests_not_listed,
    // Only the page about missing guests has these.
    reminded: m.guests_changed,
    reminded_some: m.guests_changed
  };
  const filters = $derived([
    { status: undefined, label: m.guests_all({ count: data.responses.all }) },
    ...RESPONSE_STATUS.map((status) => ({
      status,
      label: m.guests_status({ status: RESPONSE_LABELS[status](), count: data.responses[status] })
    }))
  ]);
  const about = (guest: (typeof data.guests)[number]) =>
    [
      guest.at,
      guest.addedByHost && m.guest_by_host(),
      guest.unanswered > 0 && m.guest_unanswered({ count: guest.unanswered })
    ]
      .filter(Boolean)
      .join(', ');
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.guests_title()}</title>
</svelte:head>

<Page>
  <h1>{m.guests_title()}</h1>
  {#if data.done}
    <Notice variant={/^(gone|assigned_some)$/.test(data.done) ? 'info' : 'success'} focused>
      {done[data.done]()}
    </Notice>
  {/if}
  <Numbers people={data.people} unconfirmed={data.unconfirmed} />
  {#if data.repeated.households.length > 0}
    <div>
      <p>{m.guests_repeated()}</p>
      <ul class="repeated">
        {#each data.repeated.households as { id, people } (id)}
          <li>{householdLabel(people)}</li>
        {/each}
        {#if data.repeated.more > 0}
          <li>{m.guests_repeated_more({ count: data.repeated.more })}</li>
        {/if}
      </ul>
    </div>
  {/if}
  <div>
    {#if data.cancelled}
      <Notice>{m.guests_cancelled()}</Notice>
    {:else}
      <p>{data.open ? (data.paused ? m.host_closed() : m.host_open()) : m.host_ended()}</p>
      <Deadline deadline={data.deadline} />
    {/if}
  </div>
  <div class="actions">
    {#if data.canEnter}
      <Button variant="secondary" href="{path}/new">{m.guest_add()}</Button>
    {/if}
    {#if data.questions > 0}
      <a class="standalone" href={resolve('/e/[public_id]/host/guests/answers', params)}>
        {m.answers_title()}
      </a>
    {/if}
  </div>

  {#if data.responses.all === 0}
    <p>{m.guests_empty()}</p>
    <LinkToKeep
      title={m.host_invitation_link()}
      text={m.host_invitation_link_text()}
      address={data.invitation}
    />
  {:else}
    <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
    <nav aria-label={m.guests_filter()}>
      <ul role="list">
        {#each filters as { status, label } (label)}
          <li>
            <a
              class="filter"
              href={status ? `${path}?status=${status}` : path}
              aria-current={status === data.status ? 'page' : undefined}
            >
              {label}
            </a>
          </li>
        {/each}
      </ul>
    </nav>
    {#if data.certain > 0}
      <div>
        <Button variant="secondary" href="{path}/certain">
          {m.assign_certain_link({ count: data.certain })}
        </Button>
      </div>
    {/if}
    {#if data.part.total > 0}
      <p>{m.guests_part({ from: data.part.from, to: data.part.to, total: data.part.total })}</p>
      <ul class="guests" role="list">
        {#each data.guests as guest (guest.id)}
          <ResponseRow response={guest}>
            <p class="about">{about(guest)}</p>
            {#if guest.assignment}
              <Assignment {guest} assignment={guest.assignment} {path} place={data.place} />
            {/if}
            <div class="links">
              {#if data.canConfirm && guest.unconfirmed}
                <a
                  class="standalone"
                  href="{path}/confirm?id={guest.id}"
                  aria-label={m.guest_confirm_one({ name: guest.guestName })}
                >
                  {m.guest_confirm_short()}
                </a>
              {/if}
              {#if data.canEnter}
                <a
                  class="standalone"
                  href="{path}/change?id={guest.id}"
                  aria-label={m.guest_change_one({ name: guest.guestName })}
                >
                  {m.guest_change_short()}
                </a>
              {/if}
              <a
                class="standalone"
                href="{path}/remove?id={guest.id}"
                aria-label={m.guest_remove_one({ name: guest.guestName })}
              >
                {m.guest_remove_short()}
              </a>
            </div>
          </ResponseRow>
        {/each}
      </ul>
      <Paging part={data.part} />
    {:else if data.status}
      <p>{m.guests_none_of({ status: RESPONSE_LABELS[data.status]() })}</p>
    {/if}
    <!-- eslint-enable svelte/no-navigation-without-resolve -->
    <section>
      <h2>{m.export_title()}</h2>
      <p>{m.export_text()}</p>
      <p><strong>{m.export_reminder()}</strong></p>
      <div>
        <Button variant="secondary" href={resolve('/e/[public_id]/host/guests/export', params)}>
          {m.export_link()}
        </Button>
      </div>
    </section>
  {/if}
  <a class="standalone" href={resolve('/e/[public_id]/host', params)}>{m.edit_back()}</a>
</Page>

<style>
  .actions,
  .links,
  nav ul {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
  }

  nav ul {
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

  .about {
    flex-basis: 100%;
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }

  .links {
    flex-basis: 100%;
  }

  .repeated {
    padding-inline-start: var(--space-5);
  }

  .guests {
    border-block-start: var(--border) solid var(--color-line);
  }

  section {
    display: grid;
    gap: var(--space-2);
  }
</style>
