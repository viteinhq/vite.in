<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { MAX_EXPECTED, MAX_HOUSEHOLDS, MAX_PEOPLE } from '#lib/expected.ts';
  import { householdLabel, personLabel, problemText } from '#lib/expected-text.ts';
  import { firstProblem, showProblem } from '#lib/first-problem.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Checkbox from '#lib/ui/Checkbox.svelte';
  import Choice from '#lib/ui/Choice.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Select from '#lib/ui/Select.svelte';
  import TextField from '#lib/ui/TextField.svelte';
  import UnsavedNames from '../UnsavedNames.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const path = $derived(
    resolve('/e/[public_id]/host/expected', { public_id: page.params.public_id ?? '' })
  );
  const canEdit = $derived(data.canExpect && !data.isGone);
  const isOutdated = $derived(form?.reason === 'outdated');
  /** A form that needs a correction is still about what the host has seen first. */
  const stateFor = (part: string) =>
    form?.part === part && form.state !== undefined ? form.state : data.state;
  const isFirst = $derived(
    firstProblem(
      data.people.map(({ id }) => id),
      form?.problems
    )
  );
  const ageOf = (isChild: boolean) => (isChild ? 'child' : 'adult');
  const ages = [
    { value: 'adult', label: m.guest_adult() },
    { value: 'child', label: m.guest_child() }
  ];
  const refusal = $derived.by(() => {
    if (form?.reason === 'crowded') return m.expected_crowded({ max: MAX_PEOPLE });
    if (form?.reason !== 'full') return undefined;
    return form.part === 'split'
      ? m.expected_full_households({ max: MAX_HOUSEHOLDS })
      : m.expected_full_people({ max: MAX_EXPECTED });
  });
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.expected_edit()}</title>
</svelte:head>

<Page>
  <h1>{m.expected_edit()}</h1>
  {#if data.isGone}
    <Notice variant="error" focused>{m.expected_gone()}</Notice>
  {:else if !data.canExpect}
    <!-- Only after a form, the host does not expect it. -->
    <Notice focused={form !== null}>{m.expected_cancelled()}</Notice>
  {:else if isOutdated}
    <Notice variant="error" focused>{m.expected_stale()}</Notice>
  {:else if refusal}
    <Notice variant="error" focused>{refusal}</Notice>
  {/if}
  {#if form?.revoke && data.hasLinks}<p>{m.expected_link_not_yet()}</p>{/if}
  {#if !canEdit}<UnsavedNames text={form?.typed} />{/if}
  {#if !data.isGone && (isOutdated || !data.canExpect)}
    <div>
      <p>{m.expected_now()}</p>
      <p><strong>{householdLabel(data.people)}</strong></p>
    </div>
  {/if}

  {#if canEdit}
    <!-- After going back, browsers must not fill in what was entered for another household. -->
    <form method="POST" action="?/people&id={data.id}" autocomplete="off" {@attach showProblem}>
      <input type="hidden" name="state" value={stateFor('people')} />
      <p>{m.expected_names_only()}</p>
      {#if data.hasLinks}<p>{m.expected_link_seen()}</p>{/if}
      {#each data.people as person, index (person.id)}
        {@const sent = form?.values?.[person.id]}
        {@const problem = form?.problems?.[person.id]}
        <div class="person">
          <TextField
            label={m.expected_person({ number: index + 1 })}
            name="name_{person.id}"
            value={sent?.name ?? person.name}
            autofocus={isFirst(person.id)}
            error={problem && problemText(problem)}
            required
            autocomplete="off"
          />
          <Select
            label={m.expected_age({ number: index + 1 })}
            name="age_{person.id}"
            value={sent?.age ?? ageOf(person.isChild)}
            options={ages}
          />
        </div>
      {/each}
      <div><Button>{m.expected_people_save()}</Button></div>
    </form>

    <section>
      <h2>{m.expected_person_add()}</h2>
      {#if data.people.length >= MAX_PEOPLE && form?.part !== 'add'}
        <p>{m.expected_is_crowded({ max: MAX_PEOPLE })}</p>
      {:else}
        <form method="POST" action="?/add&id={data.id}" autocomplete="off" {@attach showProblem}>
          <input type="hidden" name="state" value={stateFor('add')} />
          {#if data.hasLinks}<p>{m.expected_link_seen()}</p>{/if}
          <div class="person">
            <TextField
              label={m.expected_person_name()}
              name="name_new"
              value={form?.added?.name}
              autofocus={firstProblem(['add'], { add: form?.addedProblem })('add')}
              error={form?.addedProblem && problemText(form.addedProblem)}
              required
              autocomplete="off"
            />
            <Select
              label={m.expected_person_age()}
              name="age_new"
              value={form?.added?.age ?? ageOf(false)}
              options={ages}
            />
          </div>
          <div><Button variant="secondary">{m.expected_person_add()}</Button></div>
        </form>
      {/if}
    </section>

    {#if data.people.length > 1}
      <section>
        <h2>{m.expected_split()}</h2>
        <p>{m.expected_split_text()}</p>
        {#if data.hasLinks}
          <!-- One form with a choice, because what happens to the links counts for everybody. -->
          <form
            method="POST"
            action="?/split&id={data.id}"
            autocomplete="off"
            {@attach showProblem}
          >
            <input type="hidden" name="state" value={data.state} />
            <Choice
              legend={m.expected_split_who()}
              name="person"
              options={data.people.map((person) => ({
                value: person.id,
                label: personLabel(person)
              }))}
              value={data.people.find(({ id }) => id === form?.person)?.id}
              autofocus={firstProblem(['person'], { person: form?.splitProblem })('person')}
              error={form?.splitProblem ? m.expected_split_problem() : undefined}
              required
            />
            <p>{m.expected_link_stays()}</p>
            <Checkbox
              label={m.expected_link_revoke()}
              hint={m.expected_link_revoke_hint()}
              name="revoke"
              checked={form?.revoke}
            />
            <div><Button variant="secondary">{m.expected_split()}</Button></div>
          </form>
        {:else}
          <ul role="list">
            {#each data.people as person (person.id)}
              <li>
                <form method="POST" action="?/split&id={data.id}" autocomplete="off">
                  <input type="hidden" name="state" value={data.state} />
                  <input type="hidden" name="person" value={person.id} />
                  <Button variant="secondary">
                    {m.expected_split_one({ name: personLabel(person) })}
                  </Button>
                </form>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/if}

    <section>
      <h2>{m.expected_merge()}</h2>
      {#if data.others.length > 0}
        <p>{m.expected_merge_text({ max: MAX_PEOPLE })}</p>
        {#if data.anyLinks}<p>{m.expected_link_merge()}</p>{/if}
        <form method="POST" action="?/merge&id={data.id}" autocomplete="off" {@attach showProblem}>
          <input type="hidden" name="state" value={stateFor('merge')} />
          <Select
            label={m.expected_merge_with()}
            name="other"
            value={data.others.find(({ id }) => id === form?.other)?.value ?? ''}
            options={data.others.map(({ value, people }) => ({
              value,
              label: householdLabel(people)
            }))}
            autofocus={firstProblem(['other'], { other: form?.mergeProblem })('other')}
            error={form?.mergeProblem ? m.expected_merge_problem() : undefined}
            required
          />
          <div><Button variant="secondary">{m.expected_merge_save()}</Button></div>
        </form>
      {:else}
        <p>{m.expected_merge_none({ max: MAX_PEOPLE })}</p>
      {/if}
    </section>
  {/if}

  <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
  {#if !data.isGone}
    <a class="standalone" href="{path}/remove?id={data.id}">{m.expected_remove()}</a>
  {/if}
  <a class="standalone" href={path}>{m.expected_back()}</a>
  <!-- eslint-enable svelte/no-navigation-without-resolve -->
</Page>

<style>
  form,
  section {
    display: grid;
    gap: var(--space-4);
  }

  section {
    padding-block-start: var(--space-4);
    border-block-start: var(--border) solid var(--color-line);
  }

  ul {
    display: grid;
    justify-items: start;
    gap: var(--space-3);
  }

  .person {
    display: grid;
    gap: var(--space-3);
  }

  @media (width >= 40rem) {
    .person {
      grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
      align-items: start;
    }
  }
</style>
