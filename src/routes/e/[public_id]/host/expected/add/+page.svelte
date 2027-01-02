<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { MAX_EXPECTED, MAX_HOUSEHOLDS, MAX_LIST, MAX_PEOPLE } from '#lib/expected.ts';
  import { householdLabel, householdsPeople, problemText } from '#lib/expected-text.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import ListRow from '#lib/ui/ListRow.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import TextArea from '#lib/ui/TextArea.svelte';
  import UnsavedNames from '../UnsavedNames.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const back = $derived(
    resolve('/e/[public_id]/host/expected', { public_id: page.params.public_id ?? '' })
  );
  const preview = $derived(data.canExpect ? form?.preview : undefined);
  const wrong = $derived(form?.wrong);
  /** The other button of the preview has an action of its own. */
  const toText = '?/edit';
  const title = $derived(preview ? m.expected_preview_title() : m.expected_paste());
  const repeated = $derived.by(() => {
    if (!preview || preview.repeated.length === 0) return undefined;
    const names = preview.repeated.join(', ');
    return preview.moreRepeated > 0
      ? m.expected_repeated_more({ names, count: preview.moreRepeated })
      : names;
  });
  const fieldProblem = $derived.by(() => {
    if (wrong?.isEmpty) return m.expected_text_empty();
    if (wrong?.isLong) return m.expected_text_long({ max: MAX_LIST });
    return wrong && m.expected_text_problem();
  });
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{title}</title>
</svelte:head>

<Page>
  <h1>{title}</h1>
  {#if !data.canExpect}
    <!-- Only after a form, the host does not expect it. -->
    <Notice focused={form !== null}>{m.expected_cancelled()}</Notice>
    <UnsavedNames text={form?.unsaved} />
  {:else if preview}
    <Notice focused>
      {m.expected_preview_text({
        households: m.household_count({ count: preview.households.length }),
        people: householdsPeople(preview.households)
      })}
    </Notice>
    {#if repeated}<p>{m.expected_repeated({ names: repeated })}</p>{/if}
    {#snippet decide()}
      <form method="POST" action="?/save" autocomplete="off">
        <input type="hidden" name="key" value={preview.key} />
        <input type="hidden" name="list" value={preview.text} />
        <Button>{m.expected_save()}</Button>
        <Button variant="secondary" formaction={toText}>{m.expected_back_to_text()}</Button>
      </form>
    {/snippet}
    {@render decide()}
    <section>
      <h2>{m.expected_preview_list()}</h2>
      <ul class="households" role="list">
        {#each preview.households as { line, people } (line)}
          <ListRow title={householdLabel(people)} />
        {/each}
      </ul>
    </section>
  {:else}
    {#if form?.busy}
      <Notice variant="error" focused>{m.expected_busy()}</Notice>
    {:else if form?.used}
      <Notice focused>{m.expected_used()}</Notice>
    {:else if wrong && wrong.problems.length > 0}
      <Notice variant="error" focused>
        <p>{m.expected_problems()}</p>
        <ul>
          {#each wrong.problems as { line, start, problem } (line)}
            <li>{m.expected_line({ line, start, problem: problemText(problem) })}</li>
          {/each}
        </ul>
        {#if wrong.moreProblems > 0}
          <p>{m.expected_problems_more({ count: wrong.moreProblems })}</p>
        {/if}
      </Notice>
    {/if}
    <p>{m.expected_paste_intro()}</p>
    <figure>
      <figcaption>{m.expected_example()}</figcaption>
      <p class="example">{m.expected_example_text()}</p>
    </figure>
    <p><strong>{m.expected_names_only()}</strong> {m.expected_paste_adds()}</p>
    <form class="text" method="POST" action="?/preview" autocomplete="off">
      <input type="hidden" name="key" value={wrong?.key ?? form?.back?.key ?? data.key} />
      <!-- Without `maxlength`: it would cut off a list while somebody pastes it. -->
      <TextArea
        label={m.expected_text()}
        hint={m.expected_text_hint({
          households: MAX_HOUSEHOLDS,
          people: MAX_EXPECTED,
          size: MAX_PEOPLE
        })}
        name="list"
        rows={12}
        value={wrong?.text ?? form?.back?.text ?? form?.used?.text}
        autofocus={wrong?.problems.length === 0 || form?.back !== undefined}
        error={fieldProblem}
        autocomplete="off"
        spellcheck={false}
      />
      <div><Button>{m.expected_preview()}</Button></div>
    </form>
  {/if}
  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
  <a class="standalone" href={back}>{m.expected_back()}</a>
</Page>

<style>
  form {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }

  .text {
    display: grid;
    gap: var(--space-5);
  }

  section {
    display: grid;
    gap: var(--space-3);
  }

  .households {
    border-block-start: var(--border) solid var(--color-line);
  }

  ul:not(.households) {
    padding-inline-start: var(--space-5);
  }

  figure {
    margin: 0;
    padding-inline-start: var(--space-4);
    border-inline-start: var(--rule) solid var(--color-line);
  }

  figcaption {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }

  .example {
    white-space: pre-line;
  }
</style>
