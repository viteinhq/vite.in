<script lang="ts">
  import type { Snippet } from 'svelte';
  import { firstProblem, showProblem } from '#lib/first-problem.ts';
  import { m } from '#lib/paraglide/messages.js';
  import { answerOptions, questionLabel } from '#lib/question-text.ts';
  import { answerField, MAX_ANSWER, type Question } from '#lib/question.ts';
  import { type ResponseStatus } from '#lib/response-rules.ts';
  import {
    MAX_NAME,
    MAX_NOTE,
    parseCount,
    RESPONSE_LABELS,
    type ResponseProblems,
    type ResponseValues
  } from '#lib/response.ts';
  import Button from '#lib/ui/Button.svelte';
  import Choice from '#lib/ui/Choice.svelte';
  import More from '#lib/ui/More.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import ReplyChoice from '#lib/ui/ReplyChoice.svelte';
  import Select from '#lib/ui/Select.svelte';
  import Stepper from '#lib/ui/Stepper.svelte';
  import TextArea from '#lib/ui/TextArea.svelte';
  import TextField from '#lib/ui/TextField.svelte';

  interface Props {
    values?: ResponseValues;
    problems?: ResponseProblems;
    /** The page is here because the form was not accepted. The form always says why. */
    rejected?: boolean;
    /** What the guest can answer. */
    choices: ResponseStatus[];
    /** How many people the guest may bring. */
    maxCompanions: number;
    questions: Question[];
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
  let {
    values,
    problems: found,
    rejected = false,
    choices,
    maxCompanions,
    questions,
    submitLabel,
    changes = false,
    children
  }: Props = $props();

  const id = $props.id();
  let status = $derived(values?.status);

  const namesProblems = { many: m.response_names_many, long: m.response_names_long };
  const answerProblems = {
    missing: m.answer_missing,
    long: m.answer_long,
    unknown: m.answer_unknown
  };
  /** Follows from what is possible now, which the host may have changed since the answer was checked. */
  const isUnavailable = $derived(values?.status !== undefined && !choices.includes(values.status));
  const canCome = $derived(choices.some((choice) => choice !== 'no'));
  /** Only what the guest can correct. For «No», the server ignores companions and answers. */
  const problems = $derived<ResponseProblems>({
    ...(canCome ? found : { name: found?.name, note: found?.note }),
    status: isUnavailable ? 'unavailable' : found?.status === 'missing' ? 'missing' : undefined
  });
  const companionsProblem = $derived(
    problems.companions && m.response_companions_problem({ max: maxCompanions })
  );
  /**
   * The guest has entered companions, and the form no longer has fields for them. So it says that
   * they are left out, whatever else needs a correction.
   */
  const leftOut = $derived(
    maxCompanions === 0 &&
      canCome &&
      values !== undefined &&
      values.status !== 'no' &&
      (parseCount(values.companionAdults) !== 0 ||
        parseCount(values.companionChildren) !== 0 ||
        Boolean(values.adultNames.trim() || values.childNames.trim()))
  );
  const firstQuestion = $derived(questions.find((question) => problems.answers?.[question.id]));
  /** One message for the answer. It names what is left, so that the guest can follow it. */
  const statusProblem = $derived.by(() => {
    if (problems.status === 'missing') return m.response_status_problem();
    if (!isUnavailable) return undefined;
    const [first, second] = choices.map((choice) => RESPONSE_LABELS[choice]());
    if (!first || !second) return m.response_status_unavailable_only({ status: first ?? '' });
    return leftOut
      ? m.response_status_unavailable_alone({ first, second })
      : m.response_status_unavailable({ first, second });
  });
  /** Only what the page can show now. The host may have changed the event since the form was opened. */
  const shown = $derived({
    ...problems,
    leftOut: leftOut && !isUnavailable,
    ...(maxCompanions === 0 && {
      ...{ companions: undefined, adultNames: undefined, childNames: undefined }
    }),
    answers: firstQuestion && problems.answers
  });
  const isUnexplained = $derived(rejected && !Object.values(shown).some(Boolean));
  const isFirst = $derived(
    firstProblem(
      [
        ...(['status', 'name', 'leftOut', 'age', 'companions', 'adultNames'] as const),
        ...(['childNames', 'answers', 'note'] as const)
      ],
      rejected ? shown : undefined
    )
  );
  // The guest counts as an adult unless they say otherwise.
  const age = $derived(values ? (values.age ?? '') : 'adult');
  // The message stands at the field that needs the correction. If only the sum is too large, that
  // is the second one.
  const adults = $derived(parseCount(values?.companionAdults ?? ''));
  const isAboutAdults = $derived(adults === null || adults > maxCompanions);

  /** Everything that a field for the answer to a question needs. */
  const fieldFor = (question: Question) => {
    const { id, type, required } = question;
    const label = questionLabel(question);
    const problem = problems.answers?.[id];
    const text = required || type === 'diet' ? label : m.answer_optional({ question: label });
    return {
      text,
      hint: type === 'diet' ? m.question_diet_note() : required ? m.answer_required() : undefined,
      name: answerField(id),
      autofocus: isFirst('answers') && question === firstQuestion,
      error: problem && answerProblems[problem]()
    };
  };
  const optionsFor = (question: Question) => {
    const options = answerOptions(question);
    return options && !question.required
      ? [...options, { value: '', label: m.answer_none() }]
      : options;
  };
</script>

<!--
  A plain form on purpose: it works the same with and without JavaScript. With «No», the browser
  does not check the fields that are hidden then. The server ignores them.
-->
<form
  method="POST"
  autocomplete={changes ? 'off' : undefined}
  novalidate={status === 'no'}
  {@attach showProblem}
>
  {@render children()}
  {#if isUnexplained}
    <div data-field><Notice variant="error" focused>{m.response_not_stored()}</Notice></div>
  {/if}
  <div class="status">
    <ReplyChoice
      legend={m.response_status()}
      name="status"
      {choices}
      bind:value={status}
      autofocus={isFirst('status')}
      error={statusProblem}
      required
    />
    <p class={['about-no', { changes }]}>
      {changes ? m.response_no_hint_change() : m.response_no_hint()}
    </p>
  </div>
  <TextField
    label={m.response_name()}
    name="name"
    value={values?.name}
    autofocus={isFirst('name')}
    error={problems.name && m.response_name_problem()}
    required
    maxlength={MAX_NAME}
    autocomplete={changes ? 'off' : 'name'}
  />
  {#if shown.leftOut}
    <div data-field>
      <Notice variant="error" focused={rejected && !shown.status && !shown.name}>
        {m.response_companions_none()}
      </Notice>
    </div>
  {/if}
  <div class="coming">
    <Select
      label={m.response_age()}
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
        <More
          label={m.response_names()}
          open={Boolean(
            values?.adultNames || values?.childNames || problems.adultNames || problems.childNames
          )}
          opensWhenFilled
        >
          <!-- Without `maxlength`: it would cut off a list while somebody pastes it. -->
          <TextArea
            label={m.response_adult_names()}
            hint={m.response_names_hint()}
            name="adult_names"
            rows={2}
            value={values?.adultNames}
            autofocus={isFirst('adultNames')}
            error={problems.adultNames && namesProblems[problems.adultNames]()}
            autocomplete="off"
          />
          <TextArea
            label={m.response_child_names()}
            hint={m.response_names_hint()}
            name="child_names"
            rows={2}
            value={values?.childNames}
            autofocus={isFirst('childNames')}
            error={problems.childNames && namesProblems[problems.childNames]()}
            autocomplete="off"
          />
        </More>
      </fieldset>
    {/if}
    {#each questions as question (question.id)}
      {@const { text, ...field } = fieldFor(question)}
      {@const options = optionsFor(question)}
      {@const value = values?.answers[question.id]}
      {#if options}
        <Choice
          {...field}
          legend={text}
          {options}
          value={value ?? (question.required ? undefined : '')}
        />
      {:else}
        <TextArea
          {...field}
          label={text}
          rows={2}
          {value}
          maxlength={MAX_ANSWER}
          autocomplete="off"
        />
      {/if}
    {/each}
  </div>
  <TextArea
    label={m.response_note()}
    name="note"
    rows={3}
    value={values?.note}
    autofocus={isFirst('note')}
    error={problems.note && m.response_note_problem()}
    maxlength={MAX_NOTE}
  />
  <Button>{submitLabel}</Button>
</form>

<style>
  form,
  .coming {
    display: grid;
    gap: var(--space-5);
  }

  .status {
    display: grid;
    gap: var(--space-2);
  }

  /*
   * What only matters for guests who come appears with their answer. This does not wait for the
   * scripts. Without them, everything stays visible, and a sentence explains it.
   */
  @media (scripting: enabled) {
    @supports selector(:has(*)) {
      form:not(:has(.status :global(:is([value='yes'], [value='maybe']):checked))) .coming {
        display: none;
      }

      .about-no:not(.changes),
      form:not(:has(.status :global([value='no']:checked))) .about-no {
        display: none;
      }
    }
  }

  legend {
    padding: 0;
    margin-block-end: var(--space-2);
    font-weight: var(--weight-heading);
  }

  .about-no,
  fieldset > p {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }
</style>
