<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import Card from '../Card.svelte';
  import PrintPage from '../PrintPage.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PrintPage hint={m.print_hint_sheet()} viewOnly={!data.card.canReply}>
  <div class="page">
    {#each [1, 2, 3, 4] as number (number)}
      <!-- The same four times. Reading one is enough. -->
      <div class="quarter" aria-hidden={number > 1 || undefined}>
        <Card card={data.card} level={2} />
      </div>
    {/each}
  </div>
</PrintPage>

<style>
  .page {
    --mm: min(1mm, calc((100vw - 2 * var(--gutter)) / 210));
    display: grid;
    grid-template-columns: repeat(2, auto);
  }

  /* Where to cut. */
  .quarter {
    outline: var(--border) dashed var(--color-line);
  }

  @page {
    size: 210mm 297mm;
    margin: 0;
  }

  @media print {
    .page {
      --mm: 1mm;
    }
  }
</style>
