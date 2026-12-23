<script lang="ts">
  /** The error of a field. The mark in front makes it recognisable without colour. */
  interface Props {
    id: string;
    error?: string;
  }
  let { id, error }: Props = $props();
</script>

{#if error}
  <p {id}><span class="mark" aria-hidden="true">!</span>{error}</p>
{/if}

<style>
  p {
    display: flex;
    gap: var(--space-2);
    color: var(--color-danger);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
  }

  .mark {
    flex: none;
    inline-size: var(--mark);
    block-size: var(--mark);
    background: var(--color-danger);
    color: var(--color-on-danger);
    text-align: center;
  }
</style>
