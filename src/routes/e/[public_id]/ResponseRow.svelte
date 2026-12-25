<script lang="ts">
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
      answers: Answers;
      /** Only the host sees that the guest has decided after the deadline. */
      late?: boolean;
    };
    questions: Question[];
  }
  let { response, questions }: Props = $props();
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
  const status = $derived(RESPONSE_LABELS[response.status]());
  const answered = $derived(questions.filter(({ id }) => response.answers[id] !== undefined));
</script>

<ListRow
  title={response.guestName}
  {detail}
  status={response.late ? m.host_late({ status }) : status}
>
  {#if answered.length > 0}
    <dl>
      {#each answered as question (question.id)}
        <div>
          <dt>{questionLabel(question)}</dt>
          <dd>{answerText(question, response.answers[question.id] ?? '')}</dd>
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
