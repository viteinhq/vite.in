<script lang="ts">
  import { mapLinks } from './maps.ts';
  import { m } from './paraglide/messages.js';
  import type { Locale } from './paraglide/runtime.js';

  interface Props {
    address: string;
    /** The language of the text around the links. */
    locale: Locale;
  }
  let { address, locale }: Props = $props();
</script>

<p>
  {#each mapLinks(address) as { service, href } (service)}
    <!-- The other website learns the address of the event, but not which page it comes from. -->
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
    <a class="standalone" {href} target="_blank" rel="noreferrer">
      {m.event_map({ service }, { locale })}
    </a>
  {/each}
</p>

<style>
  p {
    display: grid;
    justify-items: inherit;
  }
</style>
