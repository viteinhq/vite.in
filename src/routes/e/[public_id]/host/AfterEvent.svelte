<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import Notice from '#lib/ui/Notice.svelte';

  /** After the start: how the host can use the event again before it is deleted. */
  interface Props {
    /** The day until which the event is kept. */
    keptUntil: string;
    hasList: boolean;
  }
  let { keptUntil, hasList }: Props = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });
</script>

<Notice>
  <p>{m.again_text({ date: keptUntil })}</p>
  <a class="standalone" href={resolve('/e/[public_id]/host/copy', params)} data-sveltekit-reload>
    {m.copy_title()}
  </a>
  {#if hasList}
    <p>{m.again_list()}</p>
    <a
      class="standalone"
      href={resolve('/e/[public_id]/host/expected/export', params)}
      data-sveltekit-reload
    >
      {m.again_download()}
    </a>
  {/if}
</Notice>
