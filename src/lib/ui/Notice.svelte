<script lang="ts">
  import type { Snippet } from 'svelte';
  import { browser } from '$app/env';
  import { m } from '#lib/paraglide/messages.js';

  /** A message. The word in front names its kind, so it does not depend on the colour. */
  interface Props {
    variant?: 'info' | 'success' | 'error';
    /** The page is here because of this message. Without JavaScript, only the focus announces it. */
    focused?: boolean;
    children: Snippet;
  }
  let { variant = 'info', focused, children }: Props = $props();
  const kinds = {
    info: m.ui_notice_info,
    success: m.ui_notice_success,
    error: m.ui_notice_error
  };
</script>

<!-- Only the server asks for the focus, for the same reason as in `firstProblem`. -->
<!-- svelte-ignore a11y_autofocus, a11y_no_noninteractive_tabindex -->
<div
  class={['notice', variant]}
  role={variant === 'error' ? 'alert' : 'status'}
  tabindex={focused ? -1 : undefined}
  autofocus={focused && !browser}
>
  <strong>{kinds[variant]()}</strong>
  <div>{@render children()}</div>
</div>

<style>
  .notice {
    --tone: var(--color-text);
    padding: var(--space-3) var(--space-4);
    border: var(--border-strong) solid var(--tone);
    border-inline-start-width: var(--space-3);
  }

  .success {
    --tone: var(--color-success);
  }

  .error {
    --tone: var(--color-danger);
  }

  strong {
    color: var(--tone);
    font-weight: var(--weight-heading);
  }
</style>
