<script lang="ts">
  import type { Snippet } from 'svelte';
  import { m } from '#lib/paraglide/messages.js';
  import { answerText, questionLabel } from '#lib/question-text.ts';
  import { type Answers, type Question } from '#lib/question.ts';
  import { type ResponseStatus } from '#lib/response-rules.ts';
  import { peopleOf, peopleText, RESPONSE_LABELS } from '#lib/response.ts';
  import ListRow from '#lib/ui/ListRow.svelte';

  /** One response in a list. */
  interface Props {
    response: {
      guestName: string;
      isChild: boolean;
      status: ResponseStatus;
      note: string | null;
      companionAdults: number;
      companionChildren: number;
      adultNames: string[];
      childNames: string[];
      answers?: Answers;
      /** Only the host sees that the guest has decided after the deadline. */
      late?: boolean;
      /** The same for a guest who has not agreed to the date as it is now. */
      unconfirmed?: boolean;
    };
    questions?: Question[];
    /** Also names the questions without an answer. */
    complete?: boolean;
    children?: Snippet;
  }
  let { response, questions = [], complete = false, children }: Props = $props();
  const detail = $derived.by(() => {
    const people = peopleOf(response);
    // An adult who comes alone is the normal case.
    const isOne = people.adults === 1 && people.children === 0;
    const hidesPeople = response.status === 'no' || isOne;
    const names = [...response.adultNames, ...response.childNames].join(', ');
    return [
      hidesPeople ? null : peopleText(people),
      names && m.response_with({ names }),
      response.note
    ]
      .filter(Boolean)
      .join('\n');
  });
  const status = $derived.by(() => {
    const status = RESPONSE_LABELS[response.status]();
    if (response.late && response.unconfirmed) return m.host_late_unconfirmed({ status });
    if (response.unconfirmed) return m.host_unconfirmed_one({ status });
    return response.late ? m.host_late({ status }) : status;
  });
  const shown = $derived(
    questions
      .map((question) => ({ question, value: response.answers?.[question.id] }))
      .filter(({ value }) => complete || value !== undefined)
  );
</script>

<ListRow title={response.guestName} {detail} {status}>
  {@render children?.()}
  {#if shown.length > 0}
    <dl>
      {#each shown as { question, value } (question.id)}
        <div>
          <dt>{questionLabel(question)}</dt>
          <dd>{value === undefined ? m.answers_unanswered() : answerText(question, value)}</dd>
        </div>
      {/each}
    </dl>
  {/if}
</ListRow>

<style>
  dl {
    display: grid;
    gap: var(--space-2);
    flex-basis: 100%;
    min-inline-size: 0;
    font-size: var(--text-sm);
  }

  dt {
    color: var(--color-text-muted);
  }

  /* An answer keeps its lines. */
  dd {
    white-space: pre-line;
  }
</style>
