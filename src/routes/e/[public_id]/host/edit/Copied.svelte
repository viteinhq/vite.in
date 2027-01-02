<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import Notice from '#lib/ui/Notice.svelte';

  /** What the host has to look at in a draft that was made out of another event. */
  interface Props {
    /** In the other event, no response counted as a no. */
    silence: boolean;
    /** The open invitation is view only, and the personal links stayed behind. */
    restricted: boolean;
    /** The picture of the other event is missing. */
    picture: boolean;
    /** When the draft is deleted. */
    draftUntil: string;
  }
  let { silence, restricted, picture, draftUntil }: Props = $props();
</script>

<Notice variant="success" focused>
  <p>{m.copied_done()}</p>
  <ul>
    <li>{m.copied_check()}</li>
    {#if silence}<li>{m.copied_silence()}</li>{/if}
    {#if restricted}<li>{m.copied_restricted()}</li>{/if}
    <li>{m.copied_deletion({ date: draftUntil })}</li>
    <li>{m.copied_link()}</li>
  </ul>
</Notice>
{#if picture}<Notice variant="error">{m.copied_picture()}</Notice>{/if}

<style>
  ul {
    display: grid;
    gap: var(--space-2);
    margin-block-start: var(--space-2);
    padding-inline-start: var(--space-5);
  }
</style>
