<script lang="ts">
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';

  /** Leads to the parts of a long list. Nothing when one page shows everything. */
  interface Props {
    part: { page: number; pages: number };
  }
  let { part }: Props = $props();

  /** The same address with another number. Everything else stays, such as the filter. */
  const to = (number: number) => {
    const { pathname, searchParams } = page.url;
    const kept = ['status', 'question'].flatMap((name) => {
      const value = searchParams.get(name);
      return value === null ? [] : [[name, value]];
    });
    const query = new URLSearchParams([...kept, ['page', String(number)]]);
    return `${pathname}?${query}`;
  };
</script>

{#if part.pages > 1}
  <!-- eslint-disable svelte/no-navigation-without-resolve -- the address of this page -->
  <nav aria-label={m.guests_pages()}>
    {#if part.page > 1}
      <a class="standalone" rel="prev" href={to(part.page - 1)}>{m.guests_previous()}</a>
    {/if}
    {#if part.page < part.pages}
      <a class="standalone" rel="next" href={to(part.page + 1)}>{m.guests_next()}</a>
    {/if}
  </nav>
  <!-- eslint-enable svelte/no-navigation-without-resolve -->
{/if}

<style>
  nav {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-6);
  }
</style>
