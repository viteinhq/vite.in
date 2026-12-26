<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import type { Locale } from '#lib/paraglide/runtime.js';
  import Message from './Message.svelte';

  /** What the host has to tell the guests after a change, because the app does not. */
  interface Props {
    invitation: string;
    message: string;
    locale: Locale;
    token: string;
  }
  let { invitation, message, locale, token }: Props = $props();
</script>

<section>
  <h2>{m.tell_title()}</h2>
  <p><strong>{m.tell_nobody()}</strong></p>
  <Message
    label={m.tell_message()}
    {...{ invitation, message, locale, token }}
    canBeCopied
    rows={6}
  />
</section>

<style>
  section {
    display: grid;
    gap: var(--space-3);
  }
</style>
