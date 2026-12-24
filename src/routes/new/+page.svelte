<script lang="ts">
  import { onMount } from 'svelte';
  import { DEFAULT_TIME_ZONE, MAX_LOCATION, MAX_TITLE } from '#lib/event.ts';
  import { isTimeZone } from '#lib/event-time.ts';
  import { firstProblem, showProblem } from '#lib/first-problem.ts';
  import { m } from '#lib/paraglide/messages.js';
  import { MAX_COMPANIONS, MAX_NAME } from '#lib/response.ts';
  import Button from '#lib/ui/Button.svelte';
  import DateTimeField from '#lib/ui/DateTimeField.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Select from '#lib/ui/Select.svelte';
  import Stepper from '#lib/ui/Stepper.svelte';
  import TextField from '#lib/ui/TextField.svelte';
  import type { PageProps } from './$types';
  import { isUntouched } from './untouched.ts';

  let { data, form }: PageProps = $props();
  const values = $derived(form?.values);
  const problems = $derived(form?.problems);

  const isFirst = $derived(
    firstProblem(
      ['title', 'hostName', 'start', 'end', 'timeZone', 'location', 'maxCompanions'],
      problems
    )
  );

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

  let timeZone = $derived(values?.timeZone ?? DEFAULT_TIME_ZONE);
  // Some time zones have several names, and browsers do not agree on them.
  let ofBrowser = $state<string>();
  const zones = $derived.by(() => {
    const known = form?.timeZones ?? data.timeZones;
    const all = !ofBrowser || known.includes(ofBrowser) ? known : [...known, ofBrowser].sort();
    return all.map((zone) => ({ value: zone, label: zone.replaceAll('_', ' ') }));
  });

  onMount(async () => {
    const field = document.querySelector<HTMLSelectElement>('select[name=time_zone]');
    if (form || !field || !(await isUntouched(field))) return;
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timeZone === DEFAULT_TIME_ZONE && isTimeZone(zone)) timeZone = ofBrowser = zone;
  });
</script>

<svelte:head>
  <title>{m.new_title()}</title>
</svelte:head>

<Page>
  <h1>{m.new_title()}</h1>
  <!-- A plain form on purpose: it works the same with and without JavaScript. -->
  <form method="POST" {@attach showProblem}>
    <input type="hidden" name="token" value={form?.token ?? data.token} />
    <TextField
      label={m.new_event_title()}
      name="title"
      value={values?.title}
      autofocus={isFirst('title')}
      error={problems?.title && m.new_event_title_problem()}
      required
      maxlength={MAX_TITLE}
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
      maxlength={MAX_NAME}
      autocomplete="name"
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
    <Select
      label={m.new_time_zone()}
      name="time_zone"
      bind:value={timeZone}
      options={zones}
      autofocus={isFirst('timeZone')}
      error={problems?.timeZone && m.new_time_zone_problem()}
      required
    />
    <TextField
      label={m.new_location()}
      name="location"
      value={values?.location}
      autofocus={isFirst('location')}
      error={problems?.location && m.new_location_problem()}
      maxlength={MAX_LOCATION}
      autocomplete="off"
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
    <Button>{m.new_publish()}</Button>
  </form>
</Page>

<style>
  form {
    display: grid;
    gap: var(--space-5);
  }
</style>
