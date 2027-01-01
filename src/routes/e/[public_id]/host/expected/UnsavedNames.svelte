<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import TextArea from '#lib/ui/TextArea.svelte';

  /** Names of a form that could not change anything any more. So the host can copy them. */
  interface Props {
    text: string | undefined;
  }
  let { text }: Props = $props();
</script>

{#if text}
  <TextArea
    label={m.expected_unsaved()}
    hint={m.expected_unsaved_hint()}
    value={text}
    rows={text.includes('\n') ? 12 : 3}
    readonly
    autocomplete="off"
    spellcheck={false}
  />
{/if}
