<script lang="ts">
  import '@fontsource-variable/archivo/wdth.css';
  import '@fontsource-variable/bodoni-moda/opsz.css';
  import '@fontsource-variable/bodoni-moda/opsz-italic.css';
  import '@fontsource-variable/bricolage-grotesque';
  import '@fontsource-variable/instrument-sans';
  import '#lib/ui/tokens.css';
  import '#lib/ui/base.css';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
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
    <!-- In a new tab, so that a form that is half filled in stays as it is. -->
    <a class="standalone" href={resolve('/privacy')} target="_blank" rel="noreferrer">
      {m.privacy_title()}
    </a>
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
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    inline-size: 100%;
    max-inline-size: calc(var(--measure) + 2 * var(--gutter));
    margin-inline: auto;
    padding: var(--space-4) calc(var(--gutter) - var(--space-3));
  }

  /* The same space around the text as in the language switch. */
  footer a {
    padding-inline: var(--space-3);
    font-size: var(--text-sm);
  }
</style>
