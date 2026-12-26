<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { peopleText, type People } from '#lib/response.ts';
  import KeyFigure from '#lib/ui/KeyFigure.svelte';

  /** For how many people the host has to plan. The yellow area of its page. */
  interface Props {
    people: { yes: People; maybe: People; no: number };
  }
  let { people }: Props = $props();
  const { yes, maybe, no } = $derived(people);
</script>

<KeyFigure
  figure={yes.adults + yes.children}
  label={m.host_coming()}
  detail={peopleText(yes)}
  others={[
    {
      figure: maybe.adults + maybe.children,
      label: m.host_maybe({ people: peopleText(maybe) })
    },
    { figure: no, label: m.host_declined() }
  ]}
/>
