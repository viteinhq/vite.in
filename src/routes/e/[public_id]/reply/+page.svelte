<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Facts from '../Facts.svelte';
  import LinkToKeep from '../LinkToKeep.svelte';
  import ResponseForm from '../ResponseForm.svelte';
  import ResponseRow from '../ResponseRow.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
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
  <ul role="list">
    <ResponseRow response={data.response} />
  </ul>
  <LinkToKeep title={m.response_link()} text={m.response_link_text()} address={data.link} />
  {#if data.open}
    <ResponseForm
      values={form?.values ?? data.values}
      problems={form?.problems}
      maxCompanions={data.maxCompanions}
      submitLabel={m.response_change()}
      changes
    >
      <input type="hidden" name="id" value={data.id} />
    </ResponseForm>
    {#if !data.full}
      <a
        class="standalone"
        href={resolve('/e/[public_id]', { public_id: page.params.public_id ?? '' })}
      >
        {m.response_another()}
      </a>
    {/if}
  {:else}
    <!-- Only after a form, the guest does not expect it. -->
    <Notice focused={form !== null}>{m.response_closed()}</Notice>
  {/if}
  <p>{m.response_deletion({ date: data.facts.keptUntil ?? '' })}</p>
</Page>
