<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import Notice from '#lib/ui/Notice.svelte';

  /** A form was opened for another date. So the guest, or the host, sees the one that applies now. */
  interface Props {
    /** One line each. */
    when: string[];
    /** The form belongs to the host. */
    host?: boolean;
  }
  let { when, host = false }: Props = $props();
</script>

<Notice variant="error" focused>
  <p>{host ? m.guest_moved() : m.response_moved()}</p>
  <p class="when">{when.join('\n')}</p>
  <p>{host ? m.guest_moved_again() : m.response_moved_again()}</p>
</Notice>

<style>
  p + p {
    margin-block-start: var(--space-2);
  }

  .when {
    font-weight: var(--weight-heading);
    white-space: pre-line;
  }
</style>
