<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import WithoutLink from '../WithoutLink.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });

  const done = {
    revoked: m.links_revoked,
    restricted: m.links_restricted_done,
    reopened: m.links_reopened_done,
    outdated: m.links_outdated,
    used: m.links_used,
    empty: m.links_empty,
    closed: m.links_closed
  };
  const isSuccess = $derived(
    data.done === 'revoked' || data.done === 'restricted' || data.done === 'reopened'
  );
  const whyNot = $derived(
    { draft: m.links_draft, started: m.links_started, cancelled: m.links_cancelled }[
      data.phase as string
    ]
  );
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.links_title()}</title>
</svelte:head>

<Page>
  <h1>{m.links_title()}</h1>
  {#if data.done}
    <Notice variant={isSuccess ? 'success' : 'error'} focused>{done[data.done]()}</Notice>
  {/if}
  <p>{m.links_intro()}</p>
  {#if whyNot}
    <p>{whyNot()}</p>
  {:else if data.households === 0}
    <p>{m.links_no_list()}</p>
  {/if}

  {#if data.canCreate && data.households > 0}
    <section>
      <h2>{m.links_single()}</h2>
      <p>{m.links_single_text()}</p>
      <a class="standalone" href={resolve('/e/[public_id]/host/expected', params)}>
        {m.expected_title()}
      </a>
    </section>
    <section>
      <h2>{m.links_all()}</h2>
      <p>{m.links_all_text()}</p>
      <p>{m.links_all_names()}</p>
      <p><strong>{m.links_all_secret()}</strong></p>
      {#if data.retired > 0}
        <Notice>{m.links_all_retired({ count: data.retired, max: data.max })}</Notice>
      {/if}
      <form method="POST" action={resolve('/e/[public_id]/host/personal/export', params)}>
        <input type="hidden" name="key" value={data.key} autocomplete="off" />
        <input type="hidden" name="state" value={data.state} autocomplete="off" />
        <Button>{m.links_all_save()}</Button>
      </form>
      <p class="hint">{m.links_all_once()}</p>
      <p class="hint">{m.export_reminder()}</p>
    </section>
  {:else}
    <a class="standalone" href={resolve('/e/[public_id]/host/expected', params)}>
      {m.expected_title()}
    </a>
  {/if}

  <section>
    <h2>{m.links_restrict()}</h2>
    {#if data.openReplies}
      <p>{m.links_open_now()}</p>
      <p>{m.links_restrict_text()}</p>
    {:else}
      <p>{m.links_restricted_now()}</p>
    {/if}
    {#if data.canRestrict}
      <p><WithoutLink households={data.households} without={data.without} /></p>
      <form method="POST" action={data.openReplies ? '?/restrict' : '?/reopen'}>
        <Button variant="secondary">
          {data.openReplies ? m.links_restrict_save() : m.links_reopen_save()}
        </Button>
      </form>
    {:else}
      <p>{m.links_restrict_fixed()}</p>
    {/if}
  </section>

  {#if data.phase !== 'draft'}
    <section>
      <h2>{m.links_revoke_all()}</h2>
      {#if data.hasLinks}
        <p>{m.links_revoke_all_text()}</p>
        <p>{m.links_revoke_keeps()}</p>
        <a class="standalone" href={resolve('/e/[public_id]/host/guests', params)}>
          {m.guests_open()}
        </a>
        <form method="POST" action="?/revoke">
          <Button variant="danger">{m.links_revoke_all()}</Button>
        </form>
      {:else}
        <p>{m.links_none()}</p>
        <p>{m.links_revoke_keeps()}</p>
      {/if}
    </section>
  {/if}
  <!-- For a draft, this leads on to its preview. -->
  <a class="standalone" href={resolve('/e/[public_id]/host', params)}>
    {data.phase === 'draft' ? m.questions_preview() : m.edit_back()}
  </a>
</Page>

<style>
  section {
    display: grid;
    gap: var(--space-3);
  }

  .hint {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }
</style>
