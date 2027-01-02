<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import EventForm from '#lib/EventForm.svelte';
  import { m } from '#lib/paraglide/messages.js';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Copied from './Copied.svelte';
  import Differences from './Differences.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const closed = $derived(
    !data.cancelled
      ? m.edit_closed()
      : data.canReinstate
        ? m.edit_cancelled()
        : m.edit_cancelled_over()
  );
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.edit_title()}</title>
</svelte:head>

<Page wide>
  <h1>{m.edit_title()}</h1>
  {#if data.copied && data.of === 'draft'}
    <Copied {...data.copied} draftUntil={data.draftUntil} />
  {/if}
  {#if form?.reason}
    <Differences
      text={form.reason === 'outdated' ? m.edit_outdated() : `${closed} ${m.edit_not_stored()}`}
      differences={form.differences}
    />
  {/if}
  {#if data.editable}
    {#if data.of === 'published'}
      <Notice>{m.edit_important()}</Notice>
    {/if}
    <EventForm
      values={form?.values ?? data.values}
      problems={form?.problems}
      timeZones={form?.timeZones ?? data.timeZones}
      locale={data.locale}
      retentionDays={data.retentionDays}
      picture={data.picture}
      submitLabel={data.of === 'draft' ? m.new_preview() : m.edit_save()}
      changes
    >
      <input type="hidden" name="of" value={data.of} />
      <!-- After a conflict, the form is about what the host sees above it. -->
      <input type="hidden" name="event_state" value={form?.state ?? data.state} />
      <input
        type="hidden"
        name="moving_deadline"
        value={form?.movingDeadline ?? data.movingDeadline}
      />
    </EventForm>
  {:else if !form?.reason}
    <Notice>{closed}</Notice>
  {/if}
  <!-- For a draft, this leads on to its preview. -->
  <a
    class="standalone"
    href={resolve('/e/[public_id]/host', { public_id: page.params.public_id ?? '' })}
  >
    {data.of === 'draft' ? m.edit_cancel() : m.edit_back()}
  </a>
</Page>
