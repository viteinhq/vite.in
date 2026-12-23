<script lang="ts">
  import Page from '#lib/ui/Page.svelte';
  import type { LayoutProps } from './$types';

  let { children }: LayoutProps = $props();
</script>

<Page>{@render children()}</Page>
