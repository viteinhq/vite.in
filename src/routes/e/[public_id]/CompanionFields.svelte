<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { parseCount, type ResponseProblems, type ResponseValues } from '#lib/response.ts';
  import More from '#lib/ui/More.svelte';
  import Stepper from '#lib/ui/Stepper.svelte';
  import TextArea from '#lib/ui/TextArea.svelte';

  /** How many adults and children come along, and their names if somebody knows them. */
  interface Props {
    legend: string;
    hint: string;
    max: number;
    values?: ResponseValues;
    problems?: ResponseProblems;
    /** Tells which field is the first one that needs a correction. */
    isFirst: (name: 'companions' | 'adultNames' | 'childNames') => boolean;
  }
  let { legend, hint, max, values, problems = {}, isFirst }: Props = $props();
  const id = $props.id();

  const namesProblems = { many: m.response_names_many, long: m.response_names_long };
  const problem = $derived(problems.companions && m.response_companions_problem({ max }));
  // The message stands at the field that needs the correction. If only the sum is too large, that
  // is the second one.
  const adults = $derived(parseCount(values?.companionAdults ?? ''));
  const isAboutAdults = $derived(adults === null || adults > max);
</script>

<fieldset aria-describedby={`${id}-hint`}>
  <legend>{legend}</legend>
  <p id="{id}-hint">{hint}</p>
  <Stepper
    label={m.response_companion_adults()}
    name="companion_adults"
    value={values?.companionAdults}
    {max}
    autofocus={isFirst('companions') && isAboutAdults}
    error={isAboutAdults ? problem : undefined}
  />
  <Stepper
    label={m.response_companion_children()}
    name="companion_children"
    value={values?.companionChildren}
    {max}
    autofocus={isFirst('companions') && !isAboutAdults}
    error={isAboutAdults ? undefined : problem}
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

<style>
  legend {
    padding: 0;
    margin-block-end: var(--space-2);
    font-weight: var(--weight-heading);
  }

  p {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }
</style>
