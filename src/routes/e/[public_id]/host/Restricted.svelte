<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import Notice from '#lib/ui/Notice.svelte';
  import WithoutLink from './WithoutLink.svelte';

  /** Only people with a personal link can respond. The host sees at once who cannot. */
  interface Props {
    households: number;
    without: number;
  }
  let { households, without }: Props = $props();
</script>

<Notice>
  <p>{m.host_restricted()}</p>
  <p><WithoutLink {households} {without} /></p>
</Notice>

<style>
  p + p {
    margin-block-start: var(--space-2);
  }
</style>
