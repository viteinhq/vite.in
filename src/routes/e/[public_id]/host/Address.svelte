<script lang="ts">
  import { onMount } from 'svelte';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';

  /** A full address for guests, to open or to copy. */
  interface Props {
    address: string;
  }
  let { address }: Props = $props();

  // Buttons that need scripts, or something that this browser does not have, do not appear.
  let canCopy = $state(false);
  onMount(() => {
    // Browsers only offer it on pages with https.
    canCopy = 'clipboard' in navigator;
  });
  let result = $state('');

  async function copy() {
    // Empty first, so that screen readers read the same sentence again.
    result = '';
    try {
      await navigator.clipboard.writeText(address);
      result = m.share_copied();
    } catch {
      result = m.share_failed();
    }
  }
</script>

<!-- The browser itself opens the address, no script of the app asks for it. -->
<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
<a class="standalone" href={address} data-sveltekit-reload>{address}</a>
<div class="ways">
  {#if canCopy}
    <Button type="button" variant="secondary" onclick={copy}>{m.share_copy()}</Button>
  {/if}
  <!-- Always there, so that screen readers notice when it says something. -->
  <p role="status">{result}</p>
</div>

<style>
  .ways {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3) var(--space-5);
  }
</style>
