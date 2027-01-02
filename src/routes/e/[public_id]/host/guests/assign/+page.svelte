<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { householdLabel } from '#lib/expected-text.ts';
  import { firstProblem } from '#lib/first-problem.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Select from '#lib/ui/Select.svelte';
  import ResponseRow from '../../../ResponseRow.svelte';
  import HouseholdSize from '../HouseholdSize.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const path = $derived(
    resolve('/e/[public_id]/host/guests', { public_id: page.params.public_id ?? '' })
  );
  const query = $derived(`&id=${data.id}${data.place.replace('?', '&')}`);
  /** A form that needs a correction is still about what the host has seen first. */
  const seen = $derived(form?.seen ?? data.decision);
  const reasons = {
    certain: m.assign_suggested_certain,
    likely: m.assign_suggested_likely,
    several: m.assign_suggested_several
  };
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.assign_title()}</title>
</svelte:head>

<Page>
  <h1>{m.assign_title()}</h1>
  {#if form?.reason === 'outdated'}
    <Notice variant="error" focused>{m.assign_stale()}</Notice>
  {:else if form?.reason === 'altered'}
    <Notice variant="error" focused>{m.assign_altered()}</Notice>
  {:else if data.isPersonal}
    <!-- Only after a form, the host does not expect it. -->
    <Notice focused={form !== null}>{m.assign_personal()}</Notice>
  {/if}
  {#if !data.isPersonal}<p>{m.assign_intro()}</p>{/if}
  <div>
    <ul role="list">
      <ResponseRow response={data.guest} />
    </ul>
    <p class="now">
      {#if data.assigned}
        <strong>{m.assign_done({ names: householdLabel(data.assigned.people) })}</strong>
        <HouseholdSize guest={data.guest} people={data.assigned.people} />
      {:else}
        <strong>{data.isNobody ? m.assign_nobody() : m.assign_none()}</strong>
      {/if}
    </p>
  </div>

  {#if data.suggestion}
    <section>
      <h2>{m.assign_suggested()}</h2>
      <p>{reasons[data.suggestion.level]()}</p>
      <form method="POST" action="?/assign{query}" autocomplete="off">
        <input type="hidden" name="seen" value={data.decision} />
        {#each data.suggestion.households as { value, people } (value)}
          <Button variant="secondary" name="household" {value}>{householdLabel(people)}</Button>
        {/each}
      </form>
      {#if data.suggestion.more > 0}
        <p>{m.assign_suggested_more({ count: data.suggestion.more })}</p>
      {/if}
    </section>
  {/if}

  {#if data.households.length > 0 && !data.isPersonal}
    <section>
      <h2>{m.assign_all()}</h2>
      <form method="POST" action="?/assign{query}" autocomplete="off">
        <input type="hidden" name="seen" value={seen} />
        <Select
          label={m.assign_select()}
          name="household"
          value=""
          options={data.households.map(({ value, people, hasResponded }) => ({
            value,
            label: hasResponded
              ? m.assign_answered({ names: householdLabel(people) })
              : householdLabel(people)
          }))}
          autofocus={firstProblem(['household'], { household: form?.problem })('household')}
          error={form?.problem ? m.assign_problem() : undefined}
          required
        />
        <Button>{m.assign_save()}</Button>
      </form>
    </section>
  {/if}

  {#if !data.isNobody && data.households.length > 0 && !data.isPersonal}
    <section>
      <h2>{m.assign_nobody_title()}</h2>
      <p>{m.assign_nobody_text()}</p>
      <form method="POST" action="?/nobody{query}" autocomplete="off">
        <input type="hidden" name="seen" value={data.decision} />
        <Button variant="secondary">{m.assign_nobody_save()}</Button>
      </form>
    </section>
  {/if}
  {#if data.decision && !data.isPersonal}
    <section>
      <h2>{m.assign_undo_title()}</h2>
      <p>{data.isNobody ? m.assign_undo_nobody() : m.assign_undo_text()}</p>
      <form method="POST" action="?/undo{query}" autocomplete="off">
        <input type="hidden" name="seen" value={data.decision} />
        <Button variant="secondary">{m.assign_undo_title()}</Button>
      </form>
    </section>
  {/if}
  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
  <a class="standalone" href={path + data.place}>{m.guests_back()}</a>
</Page>

<style>
  section,
  form {
    display: grid;
    justify-items: start;
    gap: var(--space-4);
  }

  section {
    padding-block-start: var(--space-4);
    border-block-start: var(--border) solid var(--color-line);
  }

  form {
    gap: var(--space-3);
  }

  form > :global([data-field]) {
    inline-size: 100%;
  }

  .now {
    padding-block-start: var(--space-3);
  }

  .now strong {
    font-weight: var(--weight-strong);
  }
</style>
