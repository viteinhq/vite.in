<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import { QUESTION_LABELS, questionLabel } from '#lib/question-text.ts';
  import { type Question } from '#lib/question.ts';
  import ListRow from '#lib/ui/ListRow.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import type { PageProps } from './$types';
  import QuestionForm from './QuestionForm.svelte';

  let { data, form }: PageProps = $props();
  const path = $derived(
    resolve('/e/[public_id]/host/questions', { public_id: page.params.public_id ?? '' })
  );

  const reasons = {
    answered: m.questions_answered,
    gone: m.questions_gone,
    full: m.questions_full
  };
  const replaces = $derived(form ? form.replaces : data.edited?.id);
  // The form comes back with everything that was entered, also when there is no room.
  const showsForm = $derived(
    data.editable && (form?.values !== undefined || data.edited !== undefined || !data.full)
  );
  /** A second question about diets is not possible. */
  const hasOtherDiet = $derived(
    data.questions.some(({ type, id }) => type === 'diet' && id !== replaces)
  );

  const describe = ({ type, options, required }: Question) =>
    [
      [
        ...(type === 'diet' ? [] : [QUESTION_LABELS[type]()]),
        required ? m.question_required_short() : m.question_optional_short()
      ].join(', '),
      ...(options ?? []).map((option) => `– ${option}`)
    ].join('\n');
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.questions_title()}</title>
</svelte:head>

{#snippet move(question: Question, place: number, sign: string, label: string)}
  <form method="POST" action="?/move" autocomplete="off">
    <input type="hidden" name="id" value={question.id} />
    <input type="hidden" name="place" value={place} />
    <button aria-label={label}><span aria-hidden="true">{sign}</span></button>
  </form>
{/snippet}

<Page>
  <h1>{m.questions_title()}</h1>
  {#if data.editable}
    <p>{m.questions_intro()}</p>
  {:else}
    <!-- Only after a form, the host does not expect it. -->
    <Notice focused={form !== null}>{m.questions_closed()}</Notice>
  {/if}

  {#if data.questions.length > 0}
    {#if data.editable && data.fixed}
      <p>{m.questions_fixed()}</p>
    {/if}
    <ol role="list">
      {#each data.questions as question, index (question.id)}
        {@const label = questionLabel(question)}
        <ListRow title={label} detail={describe(question)}>
          {#if data.editable}
            <div class="actions">
              {#if index > 0}
                {@render move(question, index, '↑', m.question_up({ question: label }))}
              {/if}
              {#if index < data.questions.length - 1}
                {@render move(question, index + 2, '↓', m.question_down({ question: label }))}
              {/if}
              {#if !data.fixed}
                <!-- A full load, so that the form contains this question from the beginning. -->
                <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
                <a
                  class="standalone"
                  href="{path}?edit={question.id}#form"
                  aria-label={m.question_edit_one({ question: label })}
                  data-sveltekit-reload
                >
                  {m.question_change_short()}
                </a>
              {/if}
              <a
                class="standalone"
                href="{path}/delete?id={question.id}"
                aria-label={m.question_delete_one({ question: label })}
              >
                {m.question_delete_short()}
              </a>
              <!-- eslint-enable svelte/no-navigation-without-resolve -->
            </div>
          {/if}
        </ListRow>
      {/each}
    </ol>
  {:else}
    <p>{m.questions_none()}</p>
  {/if}

  {#if showsForm}
    <section id="form">
      <h2>{replaces ? m.question_edit() : m.question_add()}</h2>
      {#if form?.reason}
        <Notice variant="error" focused>{reasons[form.reason]()}</Notice>
      {/if}
      <QuestionForm
        values={form?.values ?? data.edited?.values}
        problems={form?.problems}
        {hasOtherDiet}
      >
        <input type="hidden" name="id" value={form?.id ?? data.id} />
        {#if replaces}<input type="hidden" name="replaces" value={replaces} />{/if}
      </QuestionForm>
      {#if replaces}
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
        <a class="standalone" href={path} data-sveltekit-reload>{m.question_cancel()}</a>
      {/if}
    </section>
  {:else if data.editable}
    <p>{m.questions_full()}</p>
  {/if}

  <!-- For a draft, this leads on to its preview. -->
  <a
    class="standalone"
    href={resolve('/e/[public_id]/host', { public_id: page.params.public_id ?? '' })}
  >
    {data.isDraft ? m.questions_preview() : m.edit_back()}
  </a>
</Page>

<style>
  ol {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  section {
    display: grid;
    gap: var(--space-5);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
  }

  /* On a phone, they stand at the same place in every row. */
  @media (width < 40rem) {
    .actions {
      flex-basis: 100%;
    }
  }

  button {
    min-inline-size: var(--target);
    min-block-size: var(--target);
    padding: 0;
    border: var(--border-strong) solid var(--color-text);
    border-radius: var(--radius);
    background: transparent;
    font-size: var(--text-lg);
    line-height: var(--leading-none);
    cursor: pointer;
  }

  button:hover {
    background: var(--color-text);
    color: var(--color-bg);
  }
</style>
