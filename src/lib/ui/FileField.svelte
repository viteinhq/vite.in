<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';
  import Field from './Field.svelte';

  interface Props extends Omit<HTMLInputAttributes, 'id' | 'type' | 'value'> {
    label: string;
    hint?: string;
    error?: string;
    /** The largest file in bytes. With scripts, a larger one is not even sent. */
    maxSize: number;
    /** What the browser then says. */
    tooLarge: string;
  }
  let { label, hint, error, maxSize, tooLarge, ...rest }: Props = $props();
  const id = $props.id();

  /** Also looks at a file that somebody has chosen before the scripts arrived. */
  function checkSize(input: HTMLInputElement) {
    const check = () => {
      const isTooLarge = [...(input.files ?? [])].some(({ size }) => size > maxSize);
      input.setCustomValidity(isTooLarge ? tooLarge : '');
    };
    check();
    input.addEventListener('change', check);
    return () => input.removeEventListener('change', check);
  }
</script>

<Field {id} {label} {hint} {error}>
  {#snippet control(attributes)}
    <input {...rest} {...attributes} type="file" {@attach checkSize} />
  {/snippet}
</Field>

<style>
  /* The browser writes these texts. They break when the letters are large and the screen is small. */
  input,
  input::file-selector-button {
    white-space: normal;
  }

  input::file-selector-button {
    max-inline-size: 100%;
  }
</style>
