<script lang="ts">
  import '@fontsource-variable/archivo/wdth.css';
  import '@fontsource-variable/bodoni-moda/opsz.css';
  import '@fontsource-variable/bodoni-moda/opsz-italic.css';
  import '@fontsource-variable/bricolage-grotesque';
  import '@fontsource-variable/instrument-sans';
  import '#lib/ui/tokens.css';
  import '#lib/ui/base.css';
  import { page } from '$app/state';
  import LanguageSwitch from '#lib/ui/LanguageSwitch.svelte';
  import type { LayoutProps } from './$types';

  let { data, children }: LayoutProps = $props();

  // The server sets the first value. This follows when a link leads to a page in another language.
  $effect(() => {
    document.documentElement.lang = data.locale;
  });

  // Around an invitation, nothing may use the font of the app: the browser would load it.
  const design = $derived(page.data.design);
</script>

<div
  class="app"
  data-theme={design?.theme}
  data-variant={design?.variant}
  data-surface={design && 'invite-ground'}
>
  <div class="content">{@render children()}</div>

  <footer>
    <LanguageSwitch />
  </footer>
</div>

<style>
  .app {
    display: flex;
    flex-direction: column;
    min-block-size: 100svh;
  }

  .content {
    flex: 1;
  }

  footer {
    inline-size: 100%;
    max-inline-size: calc(var(--measure) + 2 * var(--gutter));
    margin-inline: auto;
    padding: var(--space-4) calc(var(--gutter) - var(--space-3));
  }
</style>
