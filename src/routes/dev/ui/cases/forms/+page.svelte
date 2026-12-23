<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import DateTimeField from '#lib/ui/DateTimeField.svelte';
  import ReplyChoice from '#lib/ui/ReplyChoice.svelte';
  import Select from '#lib/ui/Select.svelte';

  const names = { dateName: 'date', timeName: 'time' };
  const options = [
    { value: 'open', label: m.sample_silence_open() },
    { value: 'no', label: m.sample_silence_no() }
  ];
  const equal = [...options, { value: 'no', label: m.sample_choice_error() }];
  const unknown = 'gone';
</script>

<svelte:head>
  <title>{m.sample_title()}</title>
</svelte:head>

<!-- One form for each required field, because a browser stops at the first one. -->
<main>
  <h1>{m.sample_title()}</h1>

  <form method="GET">
    <DateTimeField
      legend={m.sample_start()}
      dateLabel={m.sample_date()}
      timeLabel={m.sample_time()}
      {...names}
      required
    />
    <Button>{m.sample_send()}</Button>
  </form>

  <form method="GET">
    <ReplyChoice legend={m.sample_reply_question()} name="reply" required />
    <Button>{m.sample_send()}</Button>
  </form>

  <form method="GET">
    <Select label={m.sample_silence()} name="required" value={unknown} {options} required />
    <Button>{m.sample_send()}</Button>
  </form>

  <form method="GET">
    <Select label={m.sample_silence()} name="optional" value={unknown} {options} />
    <Select label={m.sample_silence()} name="equal" options={equal} />
    <Button>{m.sample_send()}</Button>
  </form>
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
