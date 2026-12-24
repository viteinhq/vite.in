<script lang="ts">
  import SampleInvitation from '../SampleInvitation.svelte';
  import { EVENT, LONG_TITLE } from '../samples.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const title = $derived(data.long ? LONG_TITLE : EVENT.title);
</script>

<svelte:head>
  <title>{title}</title>
</svelte:head>

<main>
  <SampleInvitation design={data.design} {title} highlight={data.highlight} />
</main>
