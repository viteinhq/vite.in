<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import EventInvitation from '#lib/EventInvitation.svelte';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import LinkToKeep from '../../LinkToKeep.svelte';
  import Restricted from '../Restricted.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.preview_title()}</title>
</svelte:head>

<main>
  <section class="bar" aria-label={m.preview_title()}>
    {#if form?.past}
      <Notice variant="error" focused>{m.preview_past()}</Notice>
    {/if}
    <p>{m.preview_draft({ date: data.draftUntil })}</p>
    {#if data.restricted}<Restricted {...data.restricted} />{/if}
    <div class="actions">
      <form method="POST"><Button>{m.new_publish()}</Button></form>
      <Button variant="secondary" href={resolve('/e/[public_id]/host/edit', params)}>
        {m.edit()}
      </Button>
    </div>
  </section>

  <EventInvitation
    facts={data.facts}
    locale={data.invitationLocale}
    design={data.invitationDesign}
    picture={data.picture}
    calendar={{}}
  />

  <div class="more">
    <a class="standalone" href={resolve('/e/[public_id]/host/image', params)}>{m.image_title()}</a>
    <a class="standalone" href={resolve('/e/[public_id]/host/questions', params)}>
      {m.questions_title()}
    </a>
    <a class="standalone" href={resolve('/e/[public_id]/host/expected', params)}>
      {m.expected_title()}
    </a>
    <a class="standalone" href={resolve('/e/[public_id]/host/personal', params)}>
      {m.links_title()}
    </a>
    <LinkToKeep title={m.host_link()} text={m.host_link_text()} address={data.link} />
    <a class="standalone" href={resolve('/e/[public_id]/host/delete', params)}>
      {m.host_delete()}
    </a>
  </div>
</main>

<style>
  .bar,
  .more {
    display: grid;
    gap: var(--space-4);
    max-inline-size: calc(var(--measure) + 2 * var(--gutter));
    margin-inline: auto;
    padding: var(--space-5) var(--gutter);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }
</style>
