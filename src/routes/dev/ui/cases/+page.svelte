<script lang="ts">
  import { resolve } from '$app/paths';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import DateTimeField from '#lib/ui/DateTimeField.svelte';
  import Invitation from '#lib/ui/Invitation.svelte';
  import KeyFigure from '#lib/ui/KeyFigure.svelte';
  import ReplyChoice from '#lib/ui/ReplyChoice.svelte';
  import Select from '#lib/ui/Select.svelte';
  import Stepper from '#lib/ui/Stepper.svelte';
  import TextArea from '#lib/ui/TextArea.svelte';
  import TextField from '#lib/ui/TextField.svelte';
  import { designOf, THEMES } from '#lib/ui/themes.ts';
  import { EVENT } from '../samples.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const names = { dateName: 'date', timeName: 'time' };
  const sameLines = ['18 Uhr', '18 Uhr'];
</script>

<svelte:head>
  <title>{m.sample_title()}</title>
</svelte:head>

<main>
  <h1>{m.sample_title()}</h1>
  <a class="standalone" href={resolve('/dev/ui/cases/forms')}>{m.sample_link()}</a>

  <form method="GET">
    <TextField label={m.sample_name()} name="text" value={data.text} />
    <TextArea
      label={m.sample_message()}
      name="message"
      value={data.message}
      required={!data.message}
    />
    <Select
      label={m.sample_silence()}
      name="silence"
      value={data.silence}
      options={[
        { value: 'open', label: m.sample_silence_open() },
        { value: 'no', label: m.sample_silence_no() },
        { value: 'late', label: m.sample_choice_error() }
      ]}
    />
    <ReplyChoice legend={m.sample_reply_question()} name="reply" value={data.reply} />
    <Stepper label={m.sample_adults()} name="adults" value={data.adults} max={10} />
    <DateTimeField
      legend={m.sample_start()}
      dateLabel={m.sample_date()}
      timeLabel={m.sample_time()}
      {...names}
      date={data.date}
      time={data.time}
    />
    <Button>{m.sample_send()}</Button>
  </form>

  <KeyFigure
    figure={2}
    label={m.sample_figure_label()}
    others={[
      { figure: 1, label: m.sample_figure_maybe() },
      { figure: 1, label: m.sample_figure_maybe() }
    ]}
  />

  <Invitation design={designOf(THEMES[0], 1)} title={EVENT.title} when={sameLines} level={2}>
    <p>{m.sample_footer()}</p>
  </Invitation>
</main>

<style>
  main,
  form {
    display: grid;
    gap: var(--space-5);
  }

  main {
    max-inline-size: calc(var(--measure) + 2 * var(--gutter));
    margin-inline: auto;
    padding: var(--space-8) var(--gutter);
  }
</style>
