<script lang="ts">
  import LanguageSwitch from '#lib/ui/LanguageSwitch.svelte';
  import type { LayoutProps } from './$types';

  let { data, children }: LayoutProps = $props();

  // The server sets the first value. This follows when a link leads to a page in another language.
  $effect(() => {
    document.documentElement.lang = data.locale;
  });
</script>

{@render children()}

<footer>
  <LanguageSwitch />
</footer>
