<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { browser } from '$app/env';

  /**
   * Fields that most people do not need. A click shows them. Without JavaScript they are always
   * visible, in browsers that can tell. All others show the native, closed area.
   */
  interface Props {
    label: string;
    /** What is inside. */
    hint?: string;
    /** Open from the beginning, because something inside needs attention. */
    open?: boolean;
    /** Also opens when the browser fills in a text again, for example after going back. */
    opensWhenFilled?: boolean;
    children: Snippet;
  }
  let { label, hint, open = false, opensWhenFilled = false, children }: Props = $props();
  const id = $props.id();

  // Somebody may open it before the scripts arrive.
  const early = browser ? document.querySelector<HTMLDetailsElement>(`details#${id}`) : null;
  let isOpen = $derived(early ? early.open : open);
  let details: HTMLDetailsElement;

  onMount(() => {
    if (!opensWhenFilled) return;
    const look = () => {
      const inputs = details.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        'input:not([type=hidden]), textarea'
      );
      if ([...inputs].some(({ value }) => value !== '')) isOpen = true;
    };
    look();
    // Browsers fill in a form again before this event.
    addEventListener('pageshow', look);
    return () => removeEventListener('pageshow', look);
  });
</script>

<!-- The browser cannot show its message at a field that is hidden, so this opens first. -->
<details {id} bind:this={details} bind:open={isOpen} oninvalidcapture={() => (details.open = true)}>
  <summary>
    <span>
      {label}{#if hint}<span class="hint">{hint}</span>{/if}
    </span>
  </summary>
  <div class="inside">{@render children()}</div>
</details>

<style>
  summary {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-block-size: var(--target);
    inline-size: fit-content;
    color: var(--color-action);
    font-weight: var(--weight-strong);
    text-decoration: underline;
    text-underline-offset: var(--underline-offset);
    cursor: pointer;
    list-style: none;
  }

  summary::-webkit-details-marker {
    display: none;
  }

  .hint {
    display: block;
    color: var(--color-text-muted);
    font-size: var(--text-sm);
    font-weight: normal;
  }

  summary::before {
    content: '+' / '';
    font-size: var(--text-lg);
    line-height: var(--leading-none);
  }

  [open] > summary::before {
    content: '−' / '';
  }

  summary:hover {
    color: var(--color-action-hover);
  }

  .inside {
    display: grid;
    gap: var(--space-5);
    padding-block-start: var(--space-3);
  }

  @media (scripting: none) {
    @supports selector(::details-content) {
      summary {
        display: none;
      }

      details::details-content {
        content-visibility: visible;
      }

      .inside {
        padding-block-start: 0;
      }
    }
  }
</style>
