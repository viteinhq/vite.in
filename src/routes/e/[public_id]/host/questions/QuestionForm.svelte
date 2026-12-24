<script lang="ts">
  import type { Snippet } from 'svelte';
  import { firstProblem, showProblem } from '#lib/first-problem.ts';
  import { m } from '#lib/paraglide/messages.js';
  import { QUESTION_LABELS } from '#lib/question-text.ts';
  import {
    MAX_LABEL,
    type QuestionProblems,
    QUESTION_TYPE,
    type QuestionValues
  } from '#lib/question.ts';
  import Button from '#lib/ui/Button.svelte';
  import Checkbox from '#lib/ui/Checkbox.svelte';
  import Select from '#lib/ui/Select.svelte';
  import TextArea from '#lib/ui/TextArea.svelte';
  import TextField from '#lib/ui/TextField.svelte';

  interface Props {
    values?: QuestionValues;
    problems?: QuestionProblems;
    /** The event already has the prepared question, so this one cannot be the same. */
    hasOtherDiet: boolean;
    /** Hidden fields of the page. */
    children: Snippet;
  }
  let { values, problems, hasOtherDiet, children }: Props = $props();

  const type = $derived(values?.type ?? 'text');
  const isFirst = $derived(firstProblem(['type', 'label', 'options'], problems));
  const typeProblems = { unknown: m.question_type_unknown, double: m.question_type_double };
  const optionsProblems = {
    few: m.question_options_few,
    many: m.question_options_many,
    long: m.question_options_long,
    double: m.question_options_double
  };
  const types = $derived(
    QUESTION_TYPE.filter((type) => type !== 'diet' || !hasOtherDiet).map((type) => ({
      value: type,
      label: QUESTION_LABELS[type]()
    }))
  );
</script>

<!-- After going back, browsers must not fill in what was entered for another question. -->
<form method="POST" action="?/save" autocomplete="off" {@attach showProblem}>
  {@render children()}
  <Select
    label={m.question_type()}
    name="type"
    value={type}
    options={types}
    autofocus={isFirst('type')}
    error={problems?.type && typeProblems[problems.type]()}
    required
  />
  <p class="diet">{m.question_prepared()}</p>
  <div class="own">
    <!-- Not `required`, because the prepared question does not need it. The server checks it. -->
    <TextField
      label={m.question_label()}
      hint={m.question_label_hint()}
      name="label"
      value={values?.label}
      autofocus={isFirst('label')}
      error={problems?.label && m.question_label_problem()}
      maxlength={2 * MAX_LABEL}
      autocomplete="off"
    />
  </div>
  <div class="choice">
    <!-- Without `maxlength`: it would cut off a list while somebody pastes it. -->
    <TextArea
      label={m.question_options()}
      hint={m.question_options_hint()}
      name="options"
      value={values?.options}
      autofocus={isFirst('options')}
      error={problems?.options && optionsProblems[problems.options]()}
      autocomplete="off"
    />
  </div>
  <div class="own">
    <Checkbox label={m.question_required()} name="required" checked={values?.required} />
  </div>
  <Button>{m.question_save()}</Button>
</form>

<style>
  form {
    display: grid;
    gap: var(--space-5);
  }

  .diet {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }

  /* Only what belongs to the type. Browsers that cannot do this show everything. */
  @supports selector(:has(*)) {
    form:has(:global([value='diet']:checked)) .own,
    form:not(:has(:global([value='diet']:checked))) .diet,
    form:not(:has(:global([value='choice']:checked))) .choice {
      display: none;
    }
  }
</style>
