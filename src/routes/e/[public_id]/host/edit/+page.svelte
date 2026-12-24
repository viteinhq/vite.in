<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import EventForm from '#lib/EventForm.svelte';
  import { m } from '#lib/paraglide/messages.js';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.edit_title()}</title>
</svelte:head>

<Page wide>
  <h1>{m.edit_title()}</h1>
  {#if data.editable}
    <EventForm
      values={form?.values ?? data.values}
      problems={form?.problems}
      timeZones={form?.timeZones ?? data.timeZones}
      locale={data.locale}
      theme={data.eventTheme}
      retentionDays={data.retentionDays}
      submitLabel={data.of === 'draft' ? m.new_preview() : m.edit_save()}
      changes
    >
      <input type="hidden" name="of" value={data.of} />
    </EventForm>
  {:else}
    <!-- Only after a form, the host does not expect it. -->
    <Notice focused={form !== null}>{m.edit_closed()}</Notice>
  {/if}
  <!-- For a draft, this leads on to its preview. -->
  <a
    class="standalone"
    href={resolve('/e/[public_id]/host', { public_id: page.params.public_id ?? '' })}
  >
    {data.of === 'draft' ? m.edit_cancel() : m.edit_back()}
  </a>
</Page>
