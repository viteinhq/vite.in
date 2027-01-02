<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { peopleOf } from '#lib/response.ts';

  /** Names both numbers when a response has more or fewer people than its household on the list. */
  interface Props {
    guest: Parameters<typeof peopleOf>[0];
    people: unknown[];
  }
  let { guest, people }: Props = $props();
  const text = $derived.by(() => {
    const { adults, children } = peopleOf(guest);
    const [count, total] = [adults + children, people.length];
    // Whoever declines does so for everybody.
    if (guest.status === 'no' || count === total) return undefined;
    return count < total ? m.assign_fewer({ count, total }) : m.assign_more({ count, total });
  });
</script>

{#if text}<span>{text}</span>{/if}

<style>
  span {
    display: block;
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }
</style>
