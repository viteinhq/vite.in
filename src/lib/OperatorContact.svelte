<script lang="ts">
  import type { Operator } from './operator.ts';

  let { operator }: { operator: Operator } = $props();
  const isPage = $derived(operator.href.startsWith('https:'));
</script>

<!-- Another website opens beside this page and does not learn where the visitor comes from. -->
<!-- eslint-disable svelte/no-navigation-without-resolve -->
<a
  class="standalone"
  href={operator.href}
  target={isPage ? '_blank' : undefined}
  rel={isPage ? 'noreferrer' : undefined}
>
  {operator.address}
</a>
