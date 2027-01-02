<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import Card from '../Card.svelte';
  import PrintPage from '../PrintPage.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PrintPage hint={m.print_hint_card()} viewOnly={!data.card.canReply}>
  <div class="page"><Card card={data.card} level={2} /></div>
</PrintPage>

<style>
  .page {
    --mm: min(1mm, calc((100vw - 2 * var(--gutter)) / 105));
  }

  @page {
    size: 105mm 148mm;
    margin: 0;
  }

  @media print {
    .page {
      --mm: 1mm;
    }
  }
</style>
