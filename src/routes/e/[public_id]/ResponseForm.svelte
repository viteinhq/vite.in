<script lang="ts">
  import type { Snippet } from 'svelte';
  import { m } from '#lib/paraglide/messages.js';
  import { MAX_NAME, MAX_NOTE, type ResponseProblems, type ResponseValues } from '#lib/response.ts';
  import Button from '#lib/ui/Button.svelte';
  import ReplyChoice from '#lib/ui/ReplyChoice.svelte';
  import TextArea from '#lib/ui/TextArea.svelte';
  import TextField from '#lib/ui/TextField.svelte';

  interface Props {
    values?: ResponseValues;
    problems?: ResponseProblems;
    submitLabel: string;
    /**
     * The form changes a response that exists. After going back, the page may show another one, so
     * browsers must not fill in what was entered before. With `off`, Chromium does not. The HTML
     * standard asks the same of all browsers.
     */
    changes?: boolean;
    /** Hidden fields of the page. */
    children: Snippet;
  }
  let { values, problems, submitLabel, changes = false, children }: Props = $props();
</script>

<!-- A plain form on purpose: it works the same with and without JavaScript. -->
<form method="POST" autocomplete={changes ? 'off' : undefined}>
  {@render children()}
  <TextField
    label={m.response_name()}
    name="name"
    value={values?.name}
    error={problems?.name && m.response_name_problem()}
    required
    maxlength={MAX_NAME}
    autocomplete={changes ? 'off' : 'name'}
  />
  <ReplyChoice
    legend={m.response_status()}
    name="status"
    value={values?.status}
    error={problems?.status && m.response_status_problem()}
    required
  />
  <TextArea
    label={m.response_note()}
    name="note"
    value={values?.note}
    error={problems?.note && m.response_note_problem()}
    maxlength={MAX_NOTE}
  />
  <Button>{submitLabel}</Button>
</form>

<style>
  form {
    display: grid;
    gap: var(--space-5);
  }
</style>
