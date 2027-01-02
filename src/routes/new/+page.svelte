<script lang="ts">
  import CodeField from '#lib/CodeField.svelte';
  import EventForm from '#lib/EventForm.svelte';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Page from '#lib/ui/Page.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head>
  <title>{m.new_title()}</title>
</svelte:head>

{#if data.needsCode && !form?.token}
  <Page>
    <h1>{m.new_title()}</h1>
    <p>{m.code_text()}</p>
    <form method="POST">
      <CodeField problem={form?.code} wait={data.wait} operator={data.operator} />
      <div><Button>{m.code_send()}</Button></div>
    </form>
  </Page>
{:else}
  <Page wide>
    <h1>{m.new_title()}</h1>
    <EventForm
      values={form?.values}
      problems={form?.problems}
      timeZones={form?.timeZones ?? data.timeZones}
      locale={data.locale}
      retentionDays={data.retentionDays}
      submitLabel={m.new_preview()}
      focusTaken={form?.code !== undefined}
    >
      <input type="hidden" name="token" value={form?.token ?? data.token} />
      {#if form?.code}
        <CodeField problem={form.code} wait={data.wait} operator={data.operator} kept />
      {/if}
    </EventForm>
  </Page>
{/if}

<style>
  form {
    display: grid;
    gap: var(--space-5);
  }
</style>
