<script lang="ts">
  import { householdLabel } from '#lib/expected-text.ts';
  import { m } from '#lib/paraglide/messages.js';
  import type { AssignmentView } from '#lib/assignment.ts';
  import { peopleOf } from '#lib/response.ts';
  import Button from '#lib/ui/Button.svelte';
  import HouseholdSize from './HouseholdSize.svelte';

  /** To whom on the list a response belongs, or might belong. */
  interface Props {
    guest: Parameters<typeof peopleOf>[0] & { id: string; guestName: string };
    assignment: AssignmentView;
    /** The address of the list. */
    path: string;
    /** The part of the list that is open, as the rest of a query. */
    place: string;
  }
  let { guest, assignment, path, place }: Props = $props();
  const { kind } = $derived(assignment);
  const names = $derived('people' in assignment ? householdLabel(assignment.people) : '');
  const text = $derived(
    {
      assigned: () => m.assign_done({ names }),
      personal: () => m.assign_done_personal({ names }),
      nobody: m.assign_nobody,
      certain: () => m.assign_certain({ names }),
      likely: () => m.assign_likely({ names }),
      several: m.assign_several,
      none: m.assign_none
    }[kind]()
  );
  const link = $derived.by(() => {
    const { guestName: name } = guest;
    if (kind === 'assigned' || kind === 'nobody') {
      return { text: m.assign_change(), label: m.assign_change_one({ name }) };
    }
    return kind === 'several' || kind === 'none'
      ? { text: m.assign_choose(), label: m.assign_choose_one({ name }) }
      : { text: m.assign_other(), label: m.assign_other_one({ name }) };
  });
</script>

<div class="assignment">
  <p>
    {text}
    {#if assignment.kind === 'assigned' || assignment.kind === 'personal'}
      <HouseholdSize {guest} people={assignment.people} />
    {/if}
  </p>
  {#if kind !== 'personal'}
    <div class="actions">
      {#if assignment.kind === 'certain' || assignment.kind === 'likely'}
        <form method="POST" action="{path}/assign?/assign&id={guest.id}{place}" autocomplete="off">
          <input type="hidden" name="seen" value="" />
          <input type="hidden" name="household" value={assignment.value} />
          <Button
            variant="secondary"
            aria-label={m.assign_confirm_one({ name: guest.guestName, names })}
          >
            {m.assign_confirm()}
          </Button>
        </form>
      {/if}
      <!-- eslint-disable svelte/no-navigation-without-resolve -- the caller resolves it -->
      <a class="standalone" href="{path}/assign?id={guest.id}{place}" aria-label={link.label}>
        {link.text}
      </a>
      <!-- eslint-enable svelte/no-navigation-without-resolve -->
    </div>
  {/if}
</div>

<style>
  .assignment {
    display: grid;
    gap: var(--space-2);
    flex-basis: 100%;
    min-inline-size: 0;
    padding-inline-start: var(--space-4);
    border-inline-start: var(--rule) solid var(--color-line);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
  }
</style>
