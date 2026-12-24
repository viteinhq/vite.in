<script lang="ts">
  import { resolve } from '$app/paths';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Checkbox from '#lib/ui/Checkbox.svelte';
  import Choice from '#lib/ui/Choice.svelte';
  import DateField from '#lib/ui/DateField.svelte';
  import DateTimeField from '#lib/ui/DateTimeField.svelte';
  import DesignChoice from '#lib/ui/DesignChoice.svelte';
  import Dialog from '#lib/ui/Dialog.svelte';
  import ErrorPage from '#lib/ui/ErrorPage.svelte';
  import KeyFigure from '#lib/ui/KeyFigure.svelte';
  import ListRow from '#lib/ui/ListRow.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import ReplyChoice from '#lib/ui/ReplyChoice.svelte';
  import Select from '#lib/ui/Select.svelte';
  import Stepper from '#lib/ui/Stepper.svelte';
  import TextArea from '#lib/ui/TextArea.svelte';
  import TextField from '#lib/ui/TextField.svelte';
  import { designOf, THEMES } from '#lib/ui/themes.ts';
  import DeleteQuestion from './DeleteQuestion.svelte';
  import SampleInvitation from './SampleInvitation.svelte';
  import { EVENT, GUESTS } from './samples.ts';

  const names = (state: string) => ({ dateName: `date-${state}`, timeName: `time-${state}` });
  const silence = $derived([
    { value: 'open', label: m.sample_silence_open() },
    { value: 'no', label: m.sample_silence_no() }
  ]);
  const start = $derived({
    legend: m.sample_start(),
    dateLabel: m.sample_date(),
    timeLabel: m.sample_time(),
    date: '2027-06-12',
    time: '18:00',
    ...names('ok')
  });
</script>

<svelte:head>
  <title>{m.sample_title()}</title>
</svelte:head>

<main>
  <h1>{m.sample_title()}</h1>
  <p>{m.sample_intro()}</p>

  <section>
    <h2>{m.sample_buttons()}</h2>
    <div class="row">
      <Button>{m.sample_primary()}</Button>
      <Button variant="secondary">{m.sample_secondary()}</Button>
      <Button variant="danger">{m.sample_danger()}</Button>
    </div>
    <div class="row">
      <Button disabled>{m.sample_disabled()}</Button>
      <Button busy>{m.sample_busy()}</Button>
      <Button variant="secondary" busy>{m.sample_busy()}</Button>
      <a class="standalone" href="#templates">{m.sample_link()}</a>
    </div>
  </section>

  <section>
    <h2>{m.sample_fields()}</h2>
    <div class="columns">
      <TextField
        label={m.sample_name()}
        name="name"
        placeholder={m.sample_name_placeholder()}
        autocomplete="name"
      />
      <TextField label={m.sample_name()} name="name-error" error={m.sample_name_error()} />
      <TextField label={m.sample_name()} name="name-off" value={m.sample_disabled()} disabled />
      <TextArea label={m.sample_message()} hint={m.sample_message_hint()} name="message" />
      <TextArea
        label={m.sample_message()}
        hint={m.sample_message_hint()}
        error={m.sample_message_error()}
        name="message-error"
      />
      <TextArea label={m.sample_message()} name="m-off" value={m.sample_disabled()} disabled />
      <Select label={m.sample_silence()} name="silence" options={silence} />
      <Select
        label={m.sample_silence()}
        name="silence-error"
        options={silence}
        error={m.sample_choice_error()}
      />
      <Select label={m.sample_silence()} name="silence-off" options={silence} disabled />
      <DateTimeField {...start} />
      <DateTimeField {...start} {...names('error')} error={m.sample_start_error()} />
      <DateTimeField {...start} {...names('off')} disabled />
    </div>
  </section>

  <section>
    <h2>{m.sample_reply()}</h2>
    <div class="columns">
      <ReplyChoice legend={m.sample_reply_question()} name="reply" value={EVENT.reply} />
      <ReplyChoice
        legend={m.sample_reply_question()}
        name="reply-error"
        error={m.sample_reply_error()}
      />
      <ReplyChoice
        legend={m.sample_reply_question()}
        name="reply-off"
        value={EVENT.reply}
        disabled
      />
    </div>
  </section>

  <section>
    <h2>{m.sample_choice()}</h2>
    <div class="columns">
      <Choice legend={m.sample_silence()} name="choice" options={silence} />
      <Choice
        legend={m.sample_silence()}
        name="choice-error"
        options={silence}
        error={m.sample_choice_error()}
      />
      <DateField label={m.sample_date()} name="day" hint={m.sample_message_hint()} />
      <Checkbox label={m.sample_checkbox()} name="checkbox" checked />
      <Checkbox label={m.sample_checkbox()} name="checkbox-off" disabled />
    </div>
  </section>

  <section class="narrow">
    <h2>{m.design_theme()}</h2>
    <DesignChoice />
  </section>

  <section>
    <h2>{m.sample_counter()}</h2>
    <div class="columns">
      <Stepper label={m.sample_adults()} name="adults" value={1} max={10} required />
      <Stepper
        label={m.sample_adults()}
        name="adults-error"
        value={11}
        max={10}
        hint={m.sample_message_hint()}
        error={m.sample_counter_error()}
      />
      <Stepper label={m.sample_adults()} name="adults-off" value={2} disabled />
    </div>
  </section>

  <section>
    <h2>{m.sample_notices()}</h2>
    <div class="columns">
      <Notice>{m.sample_notice_info()}</Notice>
      <Notice variant="success">{m.sample_notice_success()}</Notice>
      <Notice variant="error">{m.sample_notice_error()}</Notice>
    </div>
  </section>

  <section class="narrow">
    <h2>{m.sample_figure()}</h2>
    <KeyFigure
      figure={34}
      label={m.sample_figure_label()}
      detail={m.sample_figure_detail()}
      others={[
        { figure: 5, label: m.sample_figure_maybe() },
        { figure: 3, label: m.sample_figure_no() }
      ]}
    >
      <p><a class="standalone" href="#rows">{m.sample_figure_link()}</a></p>
    </KeyFigure>
  </section>

  <section class="narrow">
    <h2 id="rows">{m.sample_rows()}</h2>
    <ul role="list">
      {#each GUESTS as guest (guest.title)}
        <ListRow {...guest} />
      {/each}
    </ul>
  </section>

  <section>
    <h2>{m.sample_dialog()}</h2>
    <Dialog
      opener={m.sample_danger()}
      action={resolve('/dev/ui/confirm')}
      title={m.sample_dialog_title()}
      cancel={m.sample_cancel()}
    >
      <DeleteQuestion />
    </Dialog>
  </section>

  <section>
    <h2>{m.sample_error_page()}</h2>
    <ErrorPage status={404} title={m.not_found_title()} text={m.not_found_text()} level={3}>
      <a class="standalone" href={resolve('/')}>{m.sample_error_link()}</a>
    </ErrorPage>
  </section>

  <section>
    <h2 id="templates">{m.sample_templates()}</h2>
    <div class="templates">
      {#each THEMES as theme (theme)}
        <div class="template">
          <p>
            <a class="standalone" href={resolve(`/dev/ui/invitation?theme=${theme}`)}>
              {m.sample_open({ theme })}
            </a>
          </p>
          <div class="phone">
            <SampleInvitation design={designOf(theme, 1)} title={EVENT.title} level={3} />
          </div>
        </div>
      {/each}
    </div>
  </section>
</main>

<style>
  main {
    max-inline-size: 80rem;
    margin-inline: auto;
    padding: var(--space-8) var(--gutter);
  }

  h1 {
    font-size: var(--text-2xl);
    font-stretch: var(--width-display);
    font-weight: var(--weight-display);
    letter-spacing: var(--tracking-display);
  }

  section {
    display: grid;
    gap: var(--space-5);
    margin-block-start: var(--space-8);
    padding-block-start: var(--space-5);
    border-block-start: var(--rule) solid;
  }

  .narrow {
    max-inline-size: var(--measure);
  }

  h2 {
    font-size: var(--text-xl);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }

  .columns {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 19rem), 1fr));
    align-items: start;
    gap: var(--space-6);
  }

  .templates {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
    align-items: start;
    gap: var(--space-6);
  }

  .template {
    display: grid;
    gap: var(--space-3);
    min-inline-size: 0;
  }

  /* As wide as on a real phone, not narrower. */
  @media (width < 30rem) {
    .phone {
      margin-inline: calc(-1 * var(--gutter));
    }
  }
</style>
