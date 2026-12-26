<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { peopleText, type People } from '#lib/response.ts';
  import KeyFigure from '#lib/ui/KeyFigure.svelte';

  /** For how many people the host has to plan. The yellow area of its page. */
  interface Props {
    people: { yes: People; maybe: People; no: number };
    /** Those among them who have not agreed to the date as it is now. */
    unconfirmed: { yes: People; maybe: People };
  }
  let { people, unconfirmed }: Props = $props();
  const { yes, maybe, no } = $derived(people);
  const count = ({ adults, children }: People) => adults + children;
  const missing = (some: People) =>
    count(some) > 0 ? m.host_unconfirmed({ people: count(some) }) : undefined;
</script>

<KeyFigure
  figure={count(yes)}
  label={m.host_coming()}
  detail={peopleText(yes)}
  note={missing(unconfirmed.yes)}
  others={[
    {
      figure: count(maybe),
      label: m.host_maybe({ people: peopleText(maybe) }),
      note: missing(unconfirmed.maybe)
    },
    { figure: no, label: m.host_declined() }
  ]}
/>
