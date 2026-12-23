<script lang="ts">
  import type { Snippet } from 'svelte';
  import Button from './Button.svelte';

  /**
   * A question in front of the page, together with the button that opens it.
   * Opening needs JavaScript. Without it, the button leads to `action`, a page with the same
   * question, so every dialog needs such a page. Must not stand inside of another form.
   */
  interface Props {
    /** The text of the button that opens the dialog. */
    opener: string;
    variant?: 'primary' | 'secondary' | 'danger';
    /** The address of the page that replaces the dialog without JavaScript. */
    action: string;
    title: string;
    cancel: string;
    /** Explanation and the form with the actual decision. */
    children: Snippet;
  }
  let { opener, variant = 'secondary', action, title, cancel, children }: Props = $props();
  const id = $props.id();
  let dialog: HTMLDialogElement;
  let cancelForm: HTMLFormElement;
</script>

<form method="GET" {action}>
  <Button
    {variant}
    aria-haspopup="dialog"
    onclick={(event: MouseEvent) => {
      event.preventDefault();
      dialog.showModal();
      // Nobody decides by pressing the same key twice.
      cancelForm.querySelector('button')?.focus();
    }}
  >
    {opener}
  </Button>
</form>

<dialog bind:this={dialog} aria-labelledby="{id}-title">
  <div class="content">
    <h2 id="{id}-title">{title}</h2>
    {@render children()}
    <!-- The browser closes the dialog and gives the focus back to the button. -->
    <form method="dialog" bind:this={cancelForm}>
      <Button variant="secondary">{cancel}</Button>
    </form>
  </div>
</dialog>

<style>
  dialog {
    inline-size: min(var(--measure), 100% - 2 * var(--space-4));
    max-block-size: calc(100dvh - 2 * var(--space-4));
    padding: 0;
    overflow: auto;
    border: var(--rule) solid var(--color-text);
    border-radius: var(--radius-field);
    background: var(--color-bg);
    color: var(--color-text);
  }

  dialog::backdrop {
    background: color-mix(in srgb, var(--color-bg) 60%, transparent);
    backdrop-filter: grayscale(1);
  }

  .content {
    display: grid;
    gap: var(--space-4);
    padding: var(--space-6);
  }

  h2 {
    font-size: var(--text-xl);
  }

  .content :global(.button) {
    inline-size: 100%;
  }
</style>
