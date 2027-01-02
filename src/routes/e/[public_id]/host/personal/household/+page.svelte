<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { householdLabel } from '#lib/expected-text.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Address from '../../Address.svelte';
  import Message from '../../Message.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });
  const guests = $derived(resolve('/e/[public_id]/host/guests', params));
  const query = $derived(`&id=${data.id}`);

  const isReminder = $derived(data.isForReminder && data.canRemind);
  const title = $derived(isReminder ? m.link_remind() : m.link_title());
  const problem = $derived(
    form &&
      'reason' in form &&
      {
        ...{ outdated: m.link_outdated, used: m.link_used },
        ...{ settled: m.link_settled, closed: m.links_closed }
      }[form.reason as 'outdated']
  );
  const created = $derived(form && 'link' in form ? form : undefined);
  const whyNot = $derived(
    { draft: m.links_draft, started: m.links_started, cancelled: m.links_cancelled }[
      data.phase as string
    ]
  );
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{title}</title>
</svelte:head>

<Page>
  <h1>{title}</h1>
  {#if problem}
    <Notice variant="error" focused>{problem()}</Notice>
  {:else if created}
    <Notice variant="success" focused>{m.link_created()}</Notice>
  {:else if data.done === 'revoked'}
    <Notice variant="success" focused>{m.links_revoked()}</Notice>
  {:else if data.isForReminder && !data.canRemind}
    <Notice>{m.link_settled()}</Notice>
  {/if}

  {#if created?.link}
    <p><strong>{householdLabel(data.people)}</strong></p>
    <Address address={created.link} />
    <Message
      label={m.share_message()}
      invitation={created.link}
      message={created.message}
      locale={data.invitationLocale}
      token={data.hostToken}
      canBeCopied
    />
    <p>{m.link_who()}</p>
  {:else}
    <div>
      <p>{m.link_names()}</p>
      <p><strong>{householdLabel(data.people)}</strong></p>
    </div>
    <p>{m.link_who()}</p>
  {/if}
  <p>
    {data.links
      ? m.link_valid({ count: data.links.valid, time: data.links.lastAt })
      : m.link_valid_none()}
  </p>

  {#if whyNot}
    <p>{whyNot()}</p>
  {:else if !created && data.canCreate}
    <!-- After going back, browsers must not fill in the form of another household. -->
    <form
      method="POST"
      action="?/create{query}{isReminder ? '&for=reminder' : ''}"
      autocomplete="off"
    >
      <input type="hidden" name="token" value={data.token} />
      <input type="hidden" name="state" value={data.state} />
      {#if data.hasOnlyOthers}<p>{m.link_other()}</p>{/if}
      {#if data.links && data.links.valid >= data.max}
        <Notice>{m.link_oldest({ max: data.max })}</Notice>
      {/if}
      {#if isReminder}<p>{m.link_remind_text()}</p>{/if}
      <div>
        <Button>
          {isReminder ? m.link_remind_save() : data.links ? m.link_create_more() : m.link_create()}
        </Button>
      </div>
      <p class="hint">{m.link_again()}</p>
    </form>
  {/if}

  {#if data.links || data.responses.length > 0}
    <section>
      <h2>{m.link_revoke()}</h2>
      {#if data.links}<p>{m.link_revoke_text()}</p>{/if}
      <p>{m.links_revoke_keeps()}</p>
      {#if data.responses.length > 0}
        <ul role="list">
          {#each data.responses as { id, guestName } (id)}
            <li>
              <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- above -->
              <a class="standalone" href="{guests}/remove?id={id}">
                {m.link_remove_response({ name: guestName })}
              </a>
            </li>
          {/each}
        </ul>
      {/if}
      {#if data.links}
        <form method="POST" action="?/revoke{query}" autocomplete="off">
          <div><Button variant="danger">{m.link_revoke()}</Button></div>
        </form>
      {/if}
    </section>
  {/if}
  {#if data.isForReminder}
    <a class="standalone" href={resolve('/e/[public_id]/host/missing', params)}>
      {m.missing_title()}
    </a>
  {/if}
  <a class="standalone" href={resolve('/e/[public_id]/host/personal', params)}>
    {m.links_back()}
  </a>
  <a class="standalone" href={resolve('/e/[public_id]/host/expected', params)}>
    {m.expected_back()}
  </a>
</Page>

<style>
  form,
  section {
    display: grid;
    gap: var(--space-3);
  }

  section {
    padding-block-start: var(--space-4);
    border-block-start: var(--border) solid var(--color-line);
  }

  .hint {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }
</style>
