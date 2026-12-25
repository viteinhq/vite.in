<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import { answerOptions, questionLabel } from '#lib/question-text.ts';
  import { RESPONSE_LABELS } from '#lib/response.ts';
  import ListRow from '#lib/ui/ListRow.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Paging from '../Paging.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });
  const path = $derived(resolve('/e/[public_id]/host/guests/answers', params));

  type Summary = NonNullable<typeof data.summaries>[number];
  /** One row for each possible answer, or one for all that are written. */
  const rowsOf = ({ question, chosen, answered, unanswered }: Summary) => [
    ...(answerOptions(question)?.map(({ value, label }) => ({
      ...{ label, count: chosen[value] ?? { yes: 0, maybe: 0 } }
    })) ?? [{ label: m.answers_answered(), count: answered }]),
    { label: m.answers_unanswered(), count: unanswered }
  ];
</script>

<svelte:head>
  <title>{m.answers_title()}</title>
</svelte:head>

{#snippet texts(written: Summary['written'])}
  <ul role="list">
    {#each written as { guestName, status, value }, index (index)}
      <ListRow title={guestName} detail={value} status={RESPONSE_LABELS[status]()} />
    {/each}
  </ul>
{/snippet}

<Page>
  <h1>{m.answers_title()}</h1>
  <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
  {#if data.written}
    {@const { question, part, written } = data.written}
    <h2>{questionLabel(question)}</h2>
    <p>{m.guests_part_answers({ from: part.from, to: part.to, total: part.total })}</p>
    {@render texts(written)}
    <Paging {part} />
    <a class="standalone" href={path}>{m.answers_back()}</a>
  {:else}
    {#if data.summaries.length > 0}
      <p>{m.answers_intro()}</p>
    {:else}
      <p>{m.answers_none()}</p>
    {/if}
    {#each data.summaries as summary (summary.question.id)}
      {@const label = questionLabel(summary.question)}
      {@const count = summary.answered.yes + summary.answered.maybe}
      <section>
        <h2>{label}</h2>
        <table>
          <thead>
            <tr>
              <th scope="col">{m.answers_answer()}</th>
              <th class="number" scope="col">{m.answers_yes()}</th>
              <th class="number" scope="col">{m.answers_maybe()}</th>
            </tr>
          </thead>
          <tbody>
            {#each rowsOf(summary) as row, index (index)}
              <tr>
                <th scope="row">{row.label}</th>
                <td class="number">{row.count.yes}</td>
                <td class="number">{row.count.maybe}</td>
              </tr>
            {/each}
          </tbody>
        </table>
        {#if summary.written.length > 0}
          {@render texts(summary.written)}
        {/if}
        {#if summary.written.length > 0 && summary.written.length < count}
          <a
            class="standalone"
            href="{path}?question={summary.question.id}"
            aria-label={m.answers_all_of({ count, question: label })}
          >
            {m.answers_all({ count })}
          </a>
        {/if}
      </section>
    {/each}
  {/if}
  <!-- eslint-enable svelte/no-navigation-without-resolve -->
  <a class="standalone" href={resolve('/e/[public_id]/host/guests', params)}>{m.guests_back()}</a>
</Page>

<style>
  section {
    display: grid;
    gap: var(--space-3);
  }

  /* The columns keep their share of the page. With large text on a small phone, a heading breaks. */
  table {
    inline-size: 100%;
    table-layout: fixed;
    border-collapse: collapse;
  }

  th {
    font-weight: var(--weight-body);
    text-align: start;
  }

  thead th {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }

  th,
  td {
    padding: var(--space-2) 0;
    border-block-end: var(--border) solid var(--color-line);
    vertical-align: baseline;
  }

  .number {
    padding-inline-start: var(--space-2);
    font-weight: var(--weight-strong);
    text-align: end;
  }

  thead .number {
    inline-size: 30%;
  }
</style>
