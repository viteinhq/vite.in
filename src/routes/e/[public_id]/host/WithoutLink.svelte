<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';

  /** How many households cannot respond while the open invitation is only for viewing. */
  interface Props {
    /** All of the list. */
    households: number;
    without: number;
  }
  let { households, without }: Props = $props();
</script>

{#if households === 0}
  {m.links_without_list()}
{:else if without === 0}
  {m.links_without_none()}
{:else}
  {m.links_without({ count: without })}
{/if}
