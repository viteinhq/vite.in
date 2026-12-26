<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { mailTo } from '#lib/share.ts';
  import LinkToKeep from '../LinkToKeep.svelte';

  /** The link of the host. It stands far from the one for guests, in a frame of its own. */
  interface Props {
    address: string;
    /** The title of the event, for the subject of the message. */
    title: string;
  }
  let { address, title }: Props = $props();
  const mail = $derived(
    mailTo(m.host_link_mail_subject({ title }), `${m.host_link_mail_text()}\n${address}`)
  );
</script>

<div class="own">
  <LinkToKeep title={m.host_link()} text={m.host_link_text()} {address} />
  <!-- Opens the mail program of the host. No page of the app is involved. -->
  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
  <a class="standalone" href={mail} rel="noreferrer">{m.host_link_mail()}</a>
  <p>{m.host_link_mail_hint()}</p>
</div>

<style>
  .own {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-4);
    border: var(--border-strong) solid var(--color-danger);
  }

  p {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }
</style>
