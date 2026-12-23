<script lang="ts">
  import { page } from '$app/state';
  import { languageName } from '#lib/locale.ts';
  import { m } from '#lib/paraglide/messages.js';
  import { getLocale, locales } from '#lib/paraglide/runtime.js';
</script>

<form method="POST" action="/locale" aria-label={m.language_label()}>
  <input type="hidden" name="page" value={page.url.pathname + page.url.search} />
  {#each locales as locale (locale)}
    <button name="locale" value={locale} lang={locale} aria-pressed={locale === getLocale()}>
      {languageName(locale)}
    </button>
  {/each}
</form>
