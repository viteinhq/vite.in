<script lang="ts">
  import EventForm from '#lib/EventForm.svelte';
  import { m } from '#lib/paraglide/messages.js';
  import Page from '#lib/ui/Page.svelte';
  import { THEMES } from '#lib/ui/themes.ts';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head>
  <title>{m.new_title()}</title>
</svelte:head>

<Page wide>
  <h1>{m.new_title()}</h1>
  <EventForm
    values={form?.values}
    problems={form?.problems}
    timeZones={form?.timeZones ?? data.timeZones}
    locale={data.locale}
    theme={THEMES[0]}
    retentionDays={data.retentionDays}
    submitLabel={m.new_preview()}
  >
    <input type="hidden" name="token" value={form?.token ?? data.token} />
  </EventForm>
</Page>
