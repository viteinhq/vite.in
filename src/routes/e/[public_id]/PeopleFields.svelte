<script lang="ts">
  import type { PersonOption } from '#lib/household-form.ts';
  import { m } from '#lib/paraglide/messages.js';
  import type { ResponseProblems } from '#lib/response.ts';
  import Checkbox from '#lib/ui/Checkbox.svelte';
  import FieldError from '#lib/ui/FieldError.svelte';

  /** Who of a household comes. Without JavaScript, too. */
  interface Props {
    people: PersonOption[];
    /** What the form contains. Two people without a name can have the same value. */
    chosen?: string[];
    /** The most people who can come. */
    max: number;
    problem?: ResponseProblems['people'];
    autofocus?: boolean;
  }
  let { people, chosen = [], max, problem, autofocus = false }: Props = $props();
  const id = $props.id();

  const labelOf = ({ name, isChild }: PersonOption) => {
    if (name === null) return isChild ? m.personal_unnamed_child() : m.personal_unnamed_adult();
    return isChild ? m.expected_child({ name }) : name;
  };
  const entries = $derived(
    people.map((person, index) => {
      const before = people.slice(0, index).filter(({ value }) => value === person.value).length;
      const times = chosen.filter((value) => value === person.value).length;
      return { ...person, index, label: labelOf(person), checked: times > before };
    })
  );
  const error = $derived(
    problem === 'missing'
      ? m.personal_people_missing()
      : problem && m.personal_people_crowded({ max })
  );
</script>

<fieldset data-field aria-describedby={error && `${id}-error`}>
  <legend>{m.personal_people()}</legend>
  {#each entries as { index, value, label, checked } (index)}
    <Checkbox
      {label}
      name="person"
      {value}
      {checked}
      autofocus={autofocus && index === 0}
      invalid={error !== undefined}
    />
  {/each}
  <FieldError id="{id}-error" {error} />
</fieldset>

<style>
  fieldset {
    display: grid;
    gap: var(--space-2);
  }

  legend {
    padding: 0;
    margin-block-end: var(--space-2);
    font-weight: var(--weight-heading);
  }
</style>
