<script lang="ts">
  import { peopleOf, peopleText, RESPONSE_LABELS, type ResponseStatus } from '#lib/response.ts';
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
    };
  }
  let { response }: Props = $props();
  const detail = $derived.by(() => {
    const people = peopleOf(response);
    // An adult who comes alone is the normal case.
    const isOne = people.adults === 1 && people.children === 0;
    const hidesPeople = response.status === 'no' || isOne;
    return [hidesPeople ? null : peopleText(people), response.note].filter(Boolean).join('\n');
  });
</script>

<ListRow title={response.guestName} {detail} status={RESPONSE_LABELS[response.status]()} />
