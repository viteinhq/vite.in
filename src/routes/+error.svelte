<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import ErrorPage from '#lib/ui/ErrorPage.svelte';

  let { error }: { error: App.Error } = $props();

  // The same page for every reason, so that nobody learns whether a link has ever been valid.
  const title = $derived(
    error.status === 404
      ? m.not_found_title()
      : error.personal
        ? m.personal_ended_title()
        : m.error_title()
  );
  const text = $derived.by(() => {
    if (error.status === 404) return m.not_found_text();
    if (error.personal) return m.personal_ended_text();
    if (error.status === 413) return m.too_large_text();
    if (error.comparing === 'page') return m.comparing_page();
    if (error.comparing === 'form') return m.comparing_form();
    return error.status === 503 ? m.busy_text() : m.error_text();
  });
</script>

<svelte:head>
  <title>{title}</title>
</svelte:head>

<main><ErrorPage status={error.status} {title} {text} /></main>
