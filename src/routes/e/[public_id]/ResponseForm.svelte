<script lang="ts">
  import type { Snippet } from 'svelte';
  import { m } from '#lib/paraglide/messages.js';
  import {
    MAX_NAME,
    MAX_NOTE,
    RESPONSE_LABELS,
    RESPONSE_STATUS,
    type ResponseProblems,
    type ResponseValues
  } from '#lib/response.ts';

  interface Props {
    values?: ResponseValues;
    problems?: ResponseProblems;
    submitLabel: string;
    /** Hidden fields of the page. */
    children: Snippet;
  }
  let { values, problems, submitLabel, children }: Props = $props();
</script>

<!-- A plain form on purpose: it works the same with and without JavaScript. -->
<form method="POST">
  {@render children()}

  <p>
    <label for="name">{m.response_name()}</label>
    <input
      id="name"
      name="name"
      required
      maxlength={MAX_NAME}
      autocomplete="name"
      value={values?.name ?? ''}
      aria-invalid={problems?.name}
      aria-describedby={problems?.name && 'name-problem'}
    />
    {#if problems?.name}<strong id="name-problem">{m.response_name_problem()}</strong>{/if}
  </p>

  <fieldset aria-describedby={problems?.status && 'status-problem'}>
    <legend>{m.response_status()}</legend>
    {#each RESPONSE_STATUS as status (status)}
      <label>
        <input
          type="radio"
          name="status"
          value={status}
          checked={values?.status === status}
          required
        />
        {RESPONSE_LABELS[status]()}
      </label>
    {/each}
    {#if problems?.status}<strong id="status-problem">{m.response_status_problem()}</strong>{/if}
  </fieldset>

  <p>
    <label for="note">{m.response_note()}</label>
    <textarea
      id="note"
      name="note"
      maxlength={MAX_NOTE}
      value={values?.note ?? ''}
      aria-invalid={problems?.note}
      aria-describedby={problems?.note && 'note-problem'}></textarea>
    {#if problems?.note}<strong id="note-problem">{m.response_note_problem()}</strong>{/if}
  </p>

  <button>{submitLabel}</button>
</form>
