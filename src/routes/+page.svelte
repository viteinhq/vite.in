<script lang="ts">
  import { resolve } from '$app/paths';
  import { BRAND_NAME } from '#lib/brand.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Invitation from '#lib/ui/Invitation.svelte';
  import Page from '#lib/ui/Page.svelte';
  import { designOf, THEMES } from '#lib/ui/themes.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const { example } = $derived(data);
</script>

<svelte:head>
  <title>{BRAND_NAME}</title>
</svelte:head>

<Page>
  <h1>{BRAND_NAME}</h1>
  <p class="benefit">{m.home_benefit()}</p>
  <p><Button href={resolve('/new')}>{m.home_create()}</Button></p>
  <section>
    <h2>{m.home_example()}</h2>
    <Invitation
      design={designOf(THEMES[0], 1)}
      title={example.title}
      when={example.when}
      date={example.date}
      day={example.day}
      place={example.location ?? undefined}
      host={m.invitation_from({ host: example.hostName })}
      description={example.description ?? undefined}
      level={3}
    />
  </section>
</Page>

<style>
  .benefit {
    font-size: var(--text-lg);
  }

  section {
    display: grid;
    gap: var(--space-3);
    min-inline-size: 0;
    margin-block-start: var(--space-8);
  }
</style>
