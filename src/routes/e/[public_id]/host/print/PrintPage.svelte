<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Page from '#lib/ui/Page.svelte';

  /** What stands around the paper on the screen. Only the paper itself is printed. */
  interface Props {
    hint: string;
    /** People can only view the invitation that the code leads to. */
    viewOnly: boolean;
    children: Snippet;
  }
  let { hint, viewOnly, children }: Props = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });

  // The button needs scripts. The menu of the browser does the same.
  let ready = $state(false);
  onMount(() => {
    ready = true;
  });
</script>

<svelte:head>
  <title>{m.print_title()}</title>
</svelte:head>

<div class="screen">
  <Page>
    <h1>{m.print_title()}</h1>
    <p>{hint}</p>
    {#if viewOnly}<p>{m.print_text_view()}</p>{/if}
    {#if ready}
      <div><Button type="button" onclick={() => print()}>{m.print_now()}</Button></div>
    {:else}
      <p>{m.print_menu()}</p>
    {/if}
    <a class="standalone" href={resolve('/e/[public_id]/host', params)} data-sveltekit-reload>
      {m.print_back()}
    </a>
  </Page>
</div>
<div class="paper">{@render children()}</div>

<style>
  .paper {
    inline-size: fit-content;
    margin-inline: auto;
    border: var(--border) solid var(--color-line);
  }

  @media print {
    .screen {
      display: none;
    }

    .paper {
      border: 0;
    }

    /* Everything around it, on every side: nothing but white paper. */
    :global(html),
    :global(body > div),
    :global(.app) {
      background: var(--paper);
    }

    :global(.app > footer) {
      display: none;
    }
  }
</style>
