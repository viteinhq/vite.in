<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';

  let { error }: { error: App.Error } = $props();

  // The same page for every reason, so that nobody learns whether a link has ever been valid.
  const title = $derived(error.status === 404 ? m.not_found_title() : m.error_title());
  const text = $derived.by(() => {
    if (error.status === 404) return m.not_found_text();
    return error.status === 413 ? m.too_large_text() : m.error_text();
  });
</script>

<svelte:head>
  <title>{title}</title>
</svelte:head>

<main>
  <h1>{title}</h1>
  <p>{text}</p>
</main>
