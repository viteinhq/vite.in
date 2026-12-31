<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Invitation from '#lib/ui/Invitation.svelte';
  import ReplyChoice from '#lib/ui/ReplyChoice.svelte';
  import Stepper from '#lib/ui/Stepper.svelte';
  import TextField from '#lib/ui/TextField.svelte';
  import type { Design } from '#lib/ui/themes.ts';
  import { EVENT } from './samples.ts';

  interface Props {
    design: Design;
    highlight?: string;
    title?: string;
    level?: 1 | 2 | 3;
  }
  let { design, title = EVENT.title, highlight, level }: Props = $props();
</script>

<Invitation
  {design}
  {title}
  {highlight}
  day={EVENT.day}
  initial={EVENT.initial}
  {level}
  when={EVENT.when}
  place={EVENT.place}
  description={EVENT.description}
>
  {#snippet calendar()}
    <a class="standalone" href="#calendar">{m.calendar_add()}</a>
  {/snippet}
  {#snippet links()}
    <a class="standalone" href="#map">{m.sample_map()}</a>
  {/snippet}
  <form method="GET" class="reply">
    <input type="hidden" name="theme" value={design.theme} />
    <ReplyChoice legend={m.sample_reply_question()} name="status" value={EVENT.reply} required />
    <TextField
      label={m.sample_name()}
      name="name"
      placeholder={m.sample_name_placeholder()}
      autocomplete="name"
    />
    <fieldset>
      <legend>{m.sample_companions()}</legend>
      <Stepper label={m.sample_adults()} name="adults" value={1} max={10} />
      <Stepper label={m.sample_children()} name="children" value={2} max={10} />
    </fieldset>
    <Button>{m.sample_send()}</Button>
    <p>{m.sample_notice_info()}</p>
    <p class="footer">{m.sample_footer()}</p>
  </form>
</Invitation>

<style>
  .reply {
    display: grid;
    gap: var(--space-5);
  }

  legend {
    padding: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
  }

  p {
    font-size: var(--text-sm);
  }

  .footer {
    color: var(--color-text-muted);
    font-size: var(--text-xs);
  }
</style>
