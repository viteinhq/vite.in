<script lang="ts">
  import { onMount } from 'svelte';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import type { Locale } from '#lib/paraglide/runtime.js';
  import { leaksSecretLink, messageOf, whatsAppLink } from '#lib/share.ts';
  import Button from '#lib/ui/Button.svelte';
  import TextArea from '#lib/ui/TextArea.svelte';

  /** Everything with which a host passes the invitation on. Nothing here comes from the server. */
  interface Props {
    /** The full address for guests. */
    invitation: string;
    /** The text for a message, which the host can change with scripts. */
    message: string;
    /** The language of the message. */
    locale: Locale;
    /** The secret part of the host's own link, so that it never becomes part of a message. */
    token: string;
    /** False while chats show the picture of the template. */
    hasPreview: boolean;
    /** True when the event can get a picture of its own by saving it again. */
    canRetry: boolean;
  }
  let { invitation, message, locale, token, hasPreview, canRetry }: Props = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });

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

  /** What the host has made of the message. It stays when the page loads its data again. */
  let changed = $state<string>();
  const text = $derived(changed ?? message);
  const isSecret = $derived(leaksSecretLink(text, token));
  let result = $state('');

  async function copy() {
    // Empty first, so that screen readers read the same sentence again.
    result = '';
    try {
      await navigator.clipboard.writeText(invitation);
      result = m.share_copied();
    } catch {
      result = m.share_failed();
    }
  }
  async function share() {
    result = '';
    try {
      await navigator.share({ text: messageOf(text, invitation) });
    } catch (error) {
      // Closing the menu is no failure.
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        result = m.share_failed();
      }
    }
  }
</script>

<section>
  <h2>{m.share_title()}</h2>
  <p>{m.share_text()}</p>
  <!-- The browser itself opens the address, no script of the app asks for it. -->
  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
  <a class="standalone" href={invitation} data-sveltekit-reload>{invitation}</a>
  <div class="ways">
    {#if canCopy}
      <Button type="button" variant="secondary" onclick={copy}>{m.share_copy()}</Button>
    {/if}
    <!-- Always there, so that screen readers notice when it says something. -->
    <p role="status">{result}</p>
  </div>

  {#if ready}
    <TextArea
      label={m.share_message()}
      hint={m.share_message_hint()}
      error={isSecret ? m.share_message_secret() : undefined}
      lang={locale}
      bind:value={() => text, (value) => (changed = value === message ? undefined : value)}
    />
  {:else}
    <h3>{m.share_message()}</h3>
    <p class="message" lang={locale}>{messageOf(message, invitation)}</p>
  {/if}
  {#if !isSecret}
    <div class="ways">
      <Button href={whatsAppLink(text, invitation)} rel="noreferrer">{m.share_whatsapp()}</Button>
      {#if canShare}
        <Button type="button" variant="secondary" onclick={share}>{m.share_menu()}</Button>
      {/if}
    </div>
  {/if}
  <p class="hint">{m.share_whatsapp_hint()}</p>
  <p class="hint">
    <span>{hasPreview ? m.share_preview_own() : m.share_preview_ready()}</span>
    {#if !hasPreview && canRetry}<span>{m.share_preview_retry()}</span>{/if}
    <span>{m.share_preview_kept()}</span>
  </p>

  <h3>{m.print_title()}</h3>
  <p>{m.print_text()}</p>
  <div class="ways">
    <a
      class="standalone"
      href={resolve('/e/[public_id]/host/print/card', params)}
      data-sveltekit-reload
    >
      {m.print_card()}
    </a>
    <a
      class="standalone"
      href={resolve('/e/[public_id]/host/print/sheet', params)}
      data-sveltekit-reload
    >
      {m.print_sheet()}
    </a>
  </div>
</section>

<style>
  section {
    display: grid;
    gap: var(--space-3);
  }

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
