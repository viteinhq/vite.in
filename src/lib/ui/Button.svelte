<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import { m } from '#lib/paraglide/messages.js';

  interface Props extends HTMLButtonAttributes {
    variant?: 'primary' | 'secondary' | 'danger';
    /** Shows that something is running. The button keeps the focus, but does nothing. */
    busy?: boolean;
    /** Leads to another page. It is a link then, and only looks like a button. */
    href?: string;
    /** For a link to somebody else. */
    rel?: 'noreferrer';
  }
  let {
    variant = 'primary',
    busy = false,
    href,
    rel,
    onclick,
    children,
    ...rest
  }: Props = $props();
</script>

{#if href !== undefined}
  <!-- A full load, for forms that have to know how the visitor came. The caller resolves it. -->
  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
  <a {href} {rel} class={['button', variant]} data-sveltekit-reload>{@render children?.()}</a>
{:else}
  <button
    {...rest}
    class={['button', variant]}
    aria-disabled={busy || undefined}
    onclick={(event) => {
      if (busy) event.preventDefault();
      else onclick?.(event);
    }}
  >
    {#if busy}
      <span class="spinner" aria-hidden="true"></span>
      <span class="visually-hidden">{m.ui_busy()}</span>
    {/if}
    {@render children?.()}
  </button>
{/if}

<style>
  .button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    min-block-size: var(--control);
    min-inline-size: var(--target);
    max-inline-size: 100%;
    padding: var(--space-2) var(--space-6);
    border: var(--border-strong) solid var(--edge, var(--fill));
    border-radius: var(--radius);
    background: var(--fill);
    color: var(--on-fill);
    font-weight: var(--weight-strong);
    line-height: var(--leading-heading);
    text-align: center;
    text-decoration: none;
    cursor: pointer;
    transition:
      background-color var(--duration) var(--ease),
      border-color var(--duration) var(--ease),
      color var(--duration) var(--ease);
  }

  .primary {
    --fill: var(--color-action);
    --on-fill: var(--color-on-action);
  }

  .primary:hover {
    --fill: var(--color-action-hover);
  }

  .danger {
    --fill: var(--color-danger);
    --on-fill: var(--color-on-danger);
  }

  .secondary {
    --edge: var(--color-text);
    --fill: transparent;
    --on-fill: var(--color-text);
  }

  .danger:hover {
    --edge: var(--color-danger);
    --fill: transparent;
    --on-fill: var(--color-danger);
  }

  .secondary:hover {
    --fill: var(--color-text);
    --on-fill: var(--color-bg);
  }

  .button:disabled {
    border: var(--border-strong) dashed var(--color-field-border);
    background: transparent;
    color: var(--color-text-muted);
    cursor: not-allowed;
  }

  .button[aria-disabled] {
    cursor: progress;
  }

  .spinner {
    flex: none;
    inline-size: var(--spinner);
    block-size: var(--spinner);
    border: var(--focus-width) solid;
    border-block-start-color: transparent;
    border-radius: 50%;
  }

  @media (prefers-reduced-motion: no-preference) {
    .spinner {
      animation: turn 1s linear infinite;
    }
  }

  @keyframes turn {
    to {
      rotate: 1turn;
    }
  }
</style>
