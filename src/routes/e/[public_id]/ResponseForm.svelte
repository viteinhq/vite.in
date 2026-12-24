<script lang="ts">
  import type { Snippet } from 'svelte';
  import { firstProblem, showProblem } from '#lib/first-problem.ts';
  import { m } from '#lib/paraglide/messages.js';
  import {
    MAX_NAME,
    MAX_NOTE,
    parseCount,
    type ResponseProblems,
    type ResponseValues
  } from '#lib/response.ts';
  import Button from '#lib/ui/Button.svelte';
  import ReplyChoice from '#lib/ui/ReplyChoice.svelte';
  import Select from '#lib/ui/Select.svelte';
  import Stepper from '#lib/ui/Stepper.svelte';
  import TextArea from '#lib/ui/TextArea.svelte';
  import TextField from '#lib/ui/TextField.svelte';

  interface Props {
    values?: ResponseValues;
    problems?: ResponseProblems;
    /** How many people the guest may bring. */
    maxCompanions: number;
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
  let { values, problems, maxCompanions, submitLabel, changes = false, children }: Props = $props();

  const id = $props.id();

  const companionsProblem = $derived(
    problems?.companions && m.response_companions_problem({ max: maxCompanions })
  );
  const isFirst = $derived(firstProblem(['name', 'status', 'age', 'companions', 'note'], problems));
  // The guest counts as an adult unless they say otherwise.
  const age = $derived(values ? (values.age ?? '') : 'adult');
  // The message stands at the field that needs the correction. If only the sum is too large, that
  // is the second one.
  const adults = $derived(parseCount(values?.companionAdults ?? ''));
  const isAboutAdults = $derived(adults === null || adults > maxCompanions);
</script>

<!-- A plain form on purpose: it works the same with and without JavaScript. -->
<form method="POST" autocomplete={changes ? 'off' : undefined} {@attach showProblem}>
  {@render children()}
  <TextField
    label={m.response_name()}
    name="name"
    value={values?.name}
    autofocus={isFirst('name')}
    error={problems?.name && m.response_name_problem()}
    required
    maxlength={MAX_NAME}
    autocomplete={changes ? 'off' : 'name'}
  />
  <ReplyChoice
    legend={m.response_status()}
    name="status"
    value={values?.status}
    autofocus={isFirst('status')}
    error={problems?.status && m.response_status_problem()}
    required
  />
  <Select
    label={m.response_age()}
    name="age"
    value={age}
    options={[
      { value: 'adult', label: m.response_adult() },
      { value: 'child', label: m.response_child() }
    ]}
    autofocus={isFirst('age')}
    error={problems?.age && m.response_age_problem()}
    required
  />
  {#if maxCompanions > 0}
    <fieldset aria-describedby={`${id}-hint`}>
      <legend>{m.response_companions()}</legend>
      <p id="{id}-hint">{m.response_companions_hint({ max: maxCompanions })}</p>
      <Stepper
        label={m.response_companion_adults()}
        name="companion_adults"
        value={values?.companionAdults}
        max={maxCompanions}
        autofocus={isFirst('companions') && isAboutAdults}
        error={isAboutAdults ? companionsProblem : undefined}
      />
      <Stepper
        label={m.response_companion_children()}
        name="companion_children"
        value={values?.companionChildren}
        max={maxCompanions}
        autofocus={isFirst('companions') && !isAboutAdults}
        error={isAboutAdults ? undefined : companionsProblem}
      />
    </fieldset>
  {/if}
  <TextArea
    label={m.response_note()}
    name="note"
    value={values?.note}
    autofocus={isFirst('note')}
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

  legend {
    padding: 0;
    margin-block-end: var(--space-2);
    font-weight: var(--weight-heading);
  }

  fieldset > p {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }
</style>
