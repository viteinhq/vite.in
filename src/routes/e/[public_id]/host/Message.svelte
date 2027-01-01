<script lang="ts">
  import { onMount } from 'svelte';
  import { m } from '#lib/paraglide/messages.js';
  import type { Locale } from '#lib/paraglide/runtime.js';
  import { leaksSecretLink, messageOf, whatsAppLink } from '#lib/share.ts';
  import Button from '#lib/ui/Button.svelte';
  import TextArea from '#lib/ui/TextArea.svelte';

  /** A finished text with the link of the invitation at its end. The host sends it, not the server. */
  interface Props {
    label: string;
    /** The full address for guests. */
    invitation: string;
    /** The text, which the host can change with scripts. */
    message: string;
    /** What the host has made of the text. It stays when the page loads its data again. */
    changed?: string;
    /** The language of the text. */
    locale: Locale;
    /** The secret part of the host's own link, so that it never becomes part of a message. */
    token: string;
    /** Also offers to copy the whole text. */
    canBeCopied?: boolean;
    /** False when WhatsApp is offered elsewhere, for each receiver. */
    hasWhatsApp?: boolean;
    /** How many lines the field shows. */
    rows?: number;
  }
  let {
    label,
    invitation,
    message,
    changed = $bindable(),
    locale,
    token,
    canBeCopied = false,
    hasWhatsApp = true,
    rows = 4
  }: Props = $props();

  // Buttons that need scripts, or something that this browser does not have, do not appear.
  let ready = $state(false);
  let canCopy = $state(false);
  let canShare = $state(false);
  onMount(() => {
    ready = true;
    // Browsers only offer them on pages with https.
    canCopy = 'clipboard' in navigator;
    canShare = 'share' in navigator;
  });

  const text = $derived(changed ?? message);
  const isSecret = $derived(leaksSecretLink(text, token));
  let result = $state('');

  async function copy() {
    // Empty first, so that screen readers read the same sentence again.
    result = '';
    try {
      await navigator.clipboard.writeText(messageOf(text, invitation));
      result = m.tell_copied();
    } catch {
      result = m.tell_failed();
    }
  }
  async function share() {
    result = '';
    try {
      await navigator.share({ text: messageOf(text, invitation) });
    } catch (error) {
      // Closing the menu is no failure.
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        result = canBeCopied ? m.tell_failed() : m.share_failed();
      }
    }
  }
</script>

{#if ready}
  <TextArea
    {label}
    hint={m.share_message_hint()}
    error={isSecret ? m.share_message_secret() : undefined}
    lang={locale}
    {rows}
    bind:value={() => text, (value) => (changed = value === message ? undefined : value)}
  />
{:else}
  <h3>{label}</h3>
  <p class="message" lang={locale}>{messageOf(message, invitation)}</p>
{/if}
{#if !isSecret}
  <div class="ways">
    {#if hasWhatsApp}
      <Button href={whatsAppLink(text, invitation)} rel="noreferrer">{m.share_whatsapp()}</Button>
    {/if}
    {#if canShare}
      <Button type="button" variant="secondary" onclick={share}>{m.share_menu()}</Button>
    {/if}
    {#if canBeCopied && canCopy}
      <Button type="button" variant="secondary" onclick={copy}>{m.tell_copy()}</Button>
    {/if}
    <!-- Always there, so that screen readers notice when it says something. -->
    <p role="status">{result}</p>
  </div>
{/if}
{#if hasWhatsApp}<p class="hint">{m.share_whatsapp_hint()}</p>{/if}

<style>
  .ways {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3) var(--space-5);
  }

  .message {
    padding: var(--space-3) var(--space-4);
    border: var(--border) solid var(--color-line);
    white-space: pre-line;
  }

  .hint {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }

  h3 {
    margin-block-start: var(--space-3);
  }
</style>
