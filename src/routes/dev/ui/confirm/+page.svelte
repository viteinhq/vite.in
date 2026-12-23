<script lang="ts">
  import { resolve } from '$app/paths';
  import { m } from '#lib/paraglide/messages.js';
  import DeleteQuestion from '../DeleteQuestion.svelte';
</script>

<svelte:head>
  <title>{m.sample_dialog_title()}</title>
</svelte:head>

<main>
  <h1>{m.sample_dialog_title()}</h1>
  <DeleteQuestion />
  <a class="standalone" href={resolve('/dev/ui')}>{m.sample_cancel()}</a>
</main>

<style>
  main {
    display: grid;
    justify-items: start;
    gap: var(--space-4);
    max-inline-size: calc(var(--measure) + 2 * var(--gutter));
    margin-inline: auto;
    padding: var(--space-8) var(--gutter);
  }

  h1 {
    font-size: var(--text-xl);
  }
</style>
