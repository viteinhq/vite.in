<script lang="ts">
  import { onMount, tick, type Snippet } from 'svelte';
  import EventInvitation from './EventInvitation.svelte';
  import { liveFacts } from './event-facts.ts';
  import { isTimeZone } from './event-time.ts';
  import {
    DEFAULT_TIME_ZONE,
    MAX_ADDRESS,
    MAX_DESCRIPTION,
    MAX_LOCATION,
    MAX_TITLE,
    readEventValues,
    type EventProblems,
    type EventValues
  } from './event.ts';
  import { firstProblem, showProblem } from './first-problem.ts';
  import { languageName } from './locale.ts';
  import { m } from './paraglide/messages.js';
  import { locales, type Locale } from './paraglide/runtime.js';
  import type { Picture } from './picture.ts';
  import { MAX_COMPANIONS, MAX_NAME } from './response.ts';
  import Button from './ui/Button.svelte';
  import Checkbox from './ui/Checkbox.svelte';
  import DateField from './ui/DateField.svelte';
  import DateTimeField from './ui/DateTimeField.svelte';
  import DesignChoice from './ui/DesignChoice.svelte';
  import More from './ui/More.svelte';
  import Select from './ui/Select.svelte';
  import Stepper from './ui/Stepper.svelte';
  import TextArea from './ui/TextArea.svelte';
  import TextField from './ui/TextField.svelte';
  import { designOf } from './ui/themes.ts';
  import { isUntouched } from './untouched.ts';

  /** Everything a host can say about an event, with a live preview beside it. */
  interface Props {
    values?: EventValues;
    problems?: EventProblems;
    timeZones: string[];
    /** The language of the page, which a new invitation gets, too. */
    locale: Locale;
    /** The setting of the operator, for the live preview. */
    retentionDays: number;
    submitLabel: string;
    /** The stored picture, for the live preview. It has a form of its own. */
    picture?: Picture;
    /** The form changes an event that exists. See `ResponseForm.svelte` for what this prevents. */
    changes?: boolean;
    /** Something in `children` needs a correction first, and gets the focus. */
    focusTaken?: boolean;
    /** Hidden fields of the page, and what stands above all others. */
    children: Snippet;
  }
  let {
    values,
    problems,
    timeZones,
    locale,
    retentionDays,
    submitLabel,
    picture,
    changes = false,
    focusTaken = false,
    children
  }: Props = $props();

  const isFirst = $derived(
    firstProblem(
      [
        ...(['theme', 'themeVariant', 'title', 'highlight', 'hostName'] as const),
        ...(['start', 'end', 'location', 'address'] as const),
        ...(['description', 'maxCompanions', 'rsvpDate', 'silenceMeans'] as const),
        ...(['timeZone', 'locale'] as const)
      ],
      focusTaken ? undefined : problems
    )
  );

  const highlightProblems = { long: m.new_highlight_long, complex: m.new_highlight_complex };
  const startFields = { dateName: 'start_date', timeName: 'start_time' };
  const endFields = { dateName: 'end_date', timeName: 'end_time' };

  const startProblems = {
    missing: m.new_start_missing,
    skipped: m.new_time_skipped,
    past: m.new_start_past,
    late: m.new_start_late
  };
  const endProblems = {
    incomplete: m.new_end_incomplete,
    skipped: m.new_time_skipped,
    early: m.new_end_early,
    late: m.new_end_late
  };

  const deadlineProblems = {
    invalid: m.new_deadline_invalid,
    past: m.new_deadline_past,
    late: m.new_deadline_late
  };
  const silenceProblems = { unknown: m.new_silence_problem, alone: m.new_silence_alone };
  const silence = $derived([
    { value: 'open', label: m.new_silence_open() },
    { value: 'no', label: m.new_silence_no() }
  ]);
  const silenceMeans = $derived(values?.silenceMeans ?? 'open');
  /** Something under «More settings» needs attention. */
  const hasOtherProblem = $derived(
    Boolean(problems?.rsvpDate ?? problems?.silenceMeans ?? problems?.timeZone ?? problems?.locale)
  );

  const languages = locales.map((value) => ({ value, label: languageName(value) }));
  let timeZone = $derived(values?.timeZone ?? DEFAULT_TIME_ZONE);
  // Some time zones have several names, and browsers do not agree on them.
  let ofBrowser = $state<string>();
  const zones = $derived.by(() => {
    const all =
      !ofBrowser || timeZones.includes(ofBrowser) ? timeZones : [...timeZones, ofBrowser].sort();
    return all.map((zone) => ({ value: zone, label: zone.replaceAll('_', ' ') }));
  });

  let form: HTMLFormElement;
  /** What the form contains right now. Only the page itself reads it, nothing is sent. */
  let entered = $state.raw<EventValues>();
  const live = $derived(entered && liveFacts(entered, retentionDays, locale));
  const read = () => {
    entered = readEventValues(new FormData(form));
  };
  const liveDesign = $derived(designOf(entered?.theme ?? '', Number(entered?.themeVariant)));
  /** On narrow screens, there is only room for the form or the preview. */
  let showsPreview = $state(false);

  onMount(() => {
    read();
    // Browsers fill in a form again before this event.
    addEventListener('pageshow', read);
    void presetTimeZone();
    return () => removeEventListener('pageshow', read);
  });

  async function presetTimeZone() {
    const field = form.querySelector<HTMLSelectElement>('select[name=time_zone]');
    if (values || !field || !(await isUntouched(field))) return;
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timeZone !== DEFAULT_TIME_ZONE || !isTimeZone(zone)) return;
    timeZone = ofBrowser = zone;
    await tick();
    read();
  }
</script>

<div class={['workspace', { preview: showsPreview }]}>
  <div class="switch" role="group" aria-label={m.live_label()}>
    {#each [{ shows: false, label: m.live_form() }, { shows: true, label: m.live_preview() }] as { shows, label } (label)}
      <button
        type="button"
        aria-pressed={showsPreview === shows}
        onclick={() => (showsPreview = shows)}
      >
        {label}
      </button>
    {/each}
  </div>

  <!-- A plain form on purpose: it works the same with and without JavaScript. -->
  <form
    method="POST"
    autocomplete={changes ? 'off' : undefined}
    bind:this={form}
    oninput={read}
    onchange={read}
    {@attach showProblem}
  >
    {@render children()}
    <DesignChoice
      theme={values?.theme}
      variant={values?.themeVariant}
      themeError={problems?.theme && m.design_problem()}
      variantError={problems?.themeVariant && m.design_variant_problem()}
      autofocusTheme={isFirst('theme')}
      autofocusVariant={isFirst('themeVariant')}
    />
    <TextField
      label={m.new_event_title()}
      name="title"
      value={values?.title}
      autofocus={isFirst('title')}
      error={problems?.title && m.new_event_title_problem()}
      required
      maxlength={2 * MAX_TITLE}
      autocomplete={changes ? 'off' : undefined}
    />
    <!-- Without `maxlength`: it would cut off the text while somebody pastes it. -->
    <TextField
      label={m.new_highlight()}
      hint={m.new_highlight_hint()}
      name="highlight"
      value={values?.highlight}
      autofocus={isFirst('highlight')}
      error={problems?.highlight && highlightProblems[problems.highlight]()}
      autocomplete="off"
    />
    <TextField
      label={m.new_host_name()}
      hint={m.new_host_name_hint()}
      name="host_name"
      value={values?.hostName}
      autofocus={isFirst('hostName')}
      error={problems?.hostName && m.new_host_name_problem()}
      required
      maxlength={2 * MAX_NAME}
      autocomplete={changes ? 'off' : 'name'}
    />
    <DateTimeField
      legend={m.new_start()}
      dateLabel={m.new_date()}
      timeLabel={m.new_time()}
      {...startFields}
      date={values?.startDate}
      time={values?.startTime}
      autofocus={isFirst('start')}
      error={problems?.start && startProblems[problems.start]()}
      required
    />
    <More
      label={m.new_end_add()}
      open={Boolean(problems?.end || values?.endDate || values?.endTime)}
      opensWhenFilled
    >
      <DateTimeField
        legend={m.new_end()}
        dateLabel={m.new_date()}
        timeLabel={m.new_time()}
        {...endFields}
        date={values?.endDate}
        time={values?.endTime}
        autofocus={isFirst('end')}
        error={problems?.end && endProblems[problems.end]()}
      />
    </More>
    <TextField
      label={m.new_location()}
      name="location"
      value={values?.location}
      autofocus={isFirst('location')}
      error={problems?.location && m.new_location_problem()}
      maxlength={2 * MAX_LOCATION}
      autocomplete={changes ? 'off' : undefined}
    />
    <TextArea
      label={m.new_address()}
      hint={m.new_address_hint()}
      name="address"
      rows={3}
      value={values?.address}
      autofocus={isFirst('address')}
      error={problems?.address && m.new_address_problem()}
      maxlength={2 * MAX_ADDRESS}
      autocomplete={changes ? 'off' : undefined}
    />
    <TextArea
      label={m.new_description()}
      hint={m.new_description_hint()}
      name="description"
      rows={6}
      value={values?.description}
      autofocus={isFirst('description')}
      error={problems?.description && m.new_description_problem()}
      maxlength={2 * MAX_DESCRIPTION}
      autocomplete={changes ? 'off' : undefined}
    />
    <Stepper
      label={m.new_companions()}
      hint={m.new_companions_hint()}
      name="max_companions"
      value={values?.maxCompanions}
      max={MAX_COMPANIONS}
      autofocus={isFirst('maxCompanions')}
      error={problems?.maxCompanions && m.new_companions_problem()}
    />
    <More label={m.new_more()} hint={m.new_more_hint()} open={hasOtherProblem}>
      <Checkbox
        label={m.new_allow_maybe()}
        name="allow_maybe"
        checked={values?.allowMaybe ?? true}
      />
      <DateField
        label={m.new_deadline()}
        hint={m.new_deadline_hint()}
        name="rsvp_date"
        value={values?.rsvpDate}
        autofocus={isFirst('rsvpDate')}
        error={problems?.rsvpDate && deadlineProblems[problems.rsvpDate]()}
      />
      <Select
        label={m.new_silence()}
        hint={m.new_silence_hint()}
        name="silence_means"
        value={silenceMeans}
        options={silence}
        autofocus={isFirst('silenceMeans')}
        error={problems?.silenceMeans && silenceProblems[problems.silenceMeans]()}
        required
      />
      <Select
        label={m.new_time_zone()}
        name="time_zone"
        bind:value={timeZone}
        options={zones}
        autofocus={isFirst('timeZone')}
        error={problems?.timeZone && m.new_time_zone_problem()}
        required
      />
      <Select
        label={m.new_locale()}
        name="locale"
        value={values?.locale ?? locale}
        options={languages}
        autofocus={isFirst('locale')}
        error={problems?.locale && m.new_locale_problem()}
        required
      />
    </More>
    <Button>{submitLabel}</Button>
  </form>

  <section class="live" aria-label={m.live_preview()}>
    {#if live}
      <EventInvitation
        facts={live.facts}
        locale={live.locale}
        design={liveDesign}
        {picture}
        level={2}
        calendar={{}}
      />
    {/if}
  </section>
</div>

<style>
  .workspace,
  form {
    display: grid;
    gap: var(--space-5);
  }

  .workspace > * {
    min-inline-size: 0;
  }

  form {
    /* A live preview that is higher than the form must not stretch the fields. */
    align-content: start;
    inline-size: 100%;
    max-inline-size: var(--measure);
  }

  /* Only scripts can fill the preview. Its place is reserved before they arrive. */
  .switch,
  .live {
    display: none;
  }

  @media (scripting: enabled) {
    .switch {
      display: flex;
    }

    .preview form {
      display: none;
    }

    .preview .live {
      display: block;
    }
  }

  /* `--measure` twice is not needed: below this width, both columns would be too narrow. */
  @media (scripting: enabled) and (min-width: 60rem) {
    .workspace {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: var(--space-12);
    }

    .switch {
      display: none;
    }

    .workspace form {
      display: grid;
    }

    .live {
      display: block;
      position: sticky;
      inset-block-start: 0;
      align-self: start;
    }
  }

  .switch button {
    flex: 1;
    min-block-size: var(--target);
    padding: var(--space-2) var(--space-3);
    border: var(--border-strong) solid var(--color-text);
    border-radius: var(--radius);
    background: transparent;
    font-weight: var(--weight-strong);
    cursor: pointer;
  }

  .switch button + button {
    border-inline-start-width: 0;
  }

  .switch [aria-pressed='true'] {
    background: var(--color-text);
    color: var(--color-bg);
    text-decoration: underline;
    text-underline-offset: var(--underline-offset);
  }
</style>
