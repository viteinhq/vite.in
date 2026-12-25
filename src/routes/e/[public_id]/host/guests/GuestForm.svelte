<script lang="ts">
  import type { Snippet } from 'svelte';
  import { firstProblem, showProblem } from '#lib/first-problem.ts';
  import { m } from '#lib/paraglide/messages.js';
  import {
    MAX_COMPANIONS,
    MAX_NAME,
    type ResponseProblems,
    type ResponseValues
  } from '#lib/response.ts';
  import Button from '#lib/ui/Button.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import ReplyChoice from '#lib/ui/ReplyChoice.svelte';
  import Select from '#lib/ui/Select.svelte';
  import TextField from '#lib/ui/TextField.svelte';
  import CompanionFields from '../../CompanionFields.svelte';

  /** What a host enters about a guest: somebody new, or a correction. */
  interface Props {
    values?: ResponseValues;
    problems?: ResponseProblems;
    /** The guest exists already. Name and age belong to the guest then. */
    changes?: boolean;
    /** «No» deletes something that is stored. */
    loses?: boolean;
    submitLabel: string;
    /** Hidden fields of the page. */
    children: Snippet;
  }
  let {
    values,
    problems = {},
    changes = false,
    loses = false,
    submitLabel,
    children
  }: Props = $props();

  let status = $derived(values?.status);
  // Most guests are adults.
  const age = $derived(values ? (values.age ?? '') : 'adult');
  const isFirst = $derived(
    firstProblem(['name', 'status', 'age', 'companions', 'adultNames', 'childNames'], problems)
  );
</script>

<!--
  Works the same with and without JavaScript. With «No», the browser does not check the fields that
  are hidden then, and the server ignores them.
-->
<form
  method="POST"
  autocomplete="off"
  novalidate={status === 'no' || problems.companions === true}
  {@attach showProblem}
>
  {@render children()}
  {#if !changes}
    <TextField
      label={m.guest_name()}
      name="name"
      value={values?.name}
      autofocus={isFirst('name')}
      error={problems.name && m.guest_name_problem()}
      required
      maxlength={MAX_NAME}
      autocomplete="off"
    />
  {/if}
  <div class="status">
    <ReplyChoice
      legend={m.guest_status()}
      name="status"
      bind:value={status}
      autofocus={isFirst('status')}
      error={problems.status && m.response_status_problem()}
      required
    />
    {#if loses}
      <div class="about-no loses"><Notice>{m.guest_change_no()}</Notice></div>
    {:else if !changes}
      <p class="about-no">{m.guest_no_hint()}</p>
    {/if}
  </div>
  <div class="coming">
    {#if !changes}
      <Select
        label={m.guest_age()}
        name="age"
        value={age}
        options={[
          { value: 'adult', label: m.response_adult() },
          { value: 'child', label: m.response_child() }
        ]}
        autofocus={isFirst('age')}
        error={problems.age && m.response_age_problem()}
        required
      />
    {/if}
    <CompanionFields
      legend={m.guest_companions()}
      hint={m.guest_companions_hint({ max: MAX_COMPANIONS })}
      max={MAX_COMPANIONS}
      {values}
      {problems}
      {isFirst}
    />
  </div>
  <div><Button>{submitLabel}</Button></div>
</form>

<style>
  form,
  .coming {
    display: grid;
    gap: var(--space-5);
  }

  .status {
    display: grid;
    gap: var(--space-3);
  }

  /* The same as in the form for guests: without scripts, everything stays visible. */
  @media (scripting: enabled) {
    @supports selector(:has(*)) {
      form:not(:has(.status :global(:is([value='yes'], [value='maybe']):checked))) .coming {
        display: none;
      }

      .about-no:not(.loses),
      form:not(:has(.status :global([value='no']:checked))) .about-no {
        display: none;
      }
    }
  }

  p {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }
</style>
