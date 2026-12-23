<script lang="ts">
  import { page } from '$app/state';
  import { languageName } from '#lib/locale.ts';
  import { m } from '#lib/paraglide/messages.js';
  import { getLocale, locales } from '#lib/paraglide/runtime.js';

  // An address that is a secret link, or an unknown one that looks like it, never becomes part of
  // a page. From there, the choice leads to the start page.
  const isSecret = $derived(!page.route.id || /^\/[hr]\//.test(page.route.id));
  const target = $derived(isSecret ? '/' : page.url.pathname + page.url.search);
</script>

<form method="POST" action="/locale" aria-label={m.language_label()}>
  <input type="hidden" name="page" value={target} />
  {#each locales as locale (locale)}
    <button name="locale" value={locale} lang={locale} aria-pressed={locale === getLocale()}>
      {languageName(locale)}
    </button>
  {/each}
</form>
