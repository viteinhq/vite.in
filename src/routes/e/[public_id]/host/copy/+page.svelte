<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import CodeField from '#lib/CodeField.svelte';
  import { firstProblem } from '#lib/first-problem.ts';
  import { m } from '#lib/paraglide/messages.js';
  import { startProblems } from '#lib/start-problems.ts';
  import Button from '#lib/ui/Button.svelte';
  import Checkbox from '#lib/ui/Checkbox.svelte';
  import DateTimeField from '#lib/ui/DateTimeField.svelte';
  import Page from '#lib/ui/Page.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const fields = { dateName: 'start_date', timeName: 'start_time' };
  // The code stands above the start, and takes the focus if it is wrong.
  const isFirst = $derived(
    firstProblem(['start'], { start: form?.code === undefined && form?.problem })
  );
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.copy_title()}</title>
</svelte:head>

{#snippet list(items: string[])}
  <ul>
    {#each items as item (item)}<li>{item}</li>{/each}
  </ul>
{/snippet}

<Page>
  <h1>{m.copy_title()}</h1>
  <p><strong>{data.title}</strong></p>
  <p>{m.copy_intro()}</p>

  <section>
    <h2>{m.copy_taken()}</h2>
    {@render list([
      m.copy_taken_texts(),
      m.copy_taken_place(),
      m.copy_taken_design(),
      m.copy_taken_questions()
    ])}
  </section>
  <section>
    <h2>{m.copy_left()}</h2>
    {@render list([m.copy_left_responses(), m.copy_left_links(), m.copy_left_dates()])}
    <p>{m.copy_left_guests()}</p>
  </section>

  <section>
    <h2>{m.copy_new()}</h2>
    <form method="POST" autocomplete="off">
      <input type="hidden" name="token" value={form?.token ?? data.token} />
      {#if data.needsCode}
        <p>{m.code_text()}</p>
        <CodeField
          problem={form?.code}
          wait={data.wait}
          operator={data.operator}
          kept={form?.code !== undefined}
        />
      {/if}
      <div class="start">
        <DateTimeField
          legend={m.copy_start()}
          dateLabel={m.new_date()}
          timeLabel={m.new_time()}
          {...fields}
          date={form?.startDate}
          time={form?.startTime ?? data.startTime}
          autofocus={isFirst('start')}
          error={form?.problem && startProblems[form.problem]()}
          required
        />
        <p>{m.copy_start_hint({ zone: data.timeZone.replaceAll('_', ' ') })}</p>
      </div>
      {#if data.people > 0}
        <div class="guests">
          <h3>{m.expected_title()}</h3>
          <Checkbox
            label={m.copy_guests({ count: data.people })}
            hint={m.copy_guests_hint()}
            name="guests"
            checked={form?.withGuests}
          />
          <p>{m.copy_guests_kept()}</p>
        </div>
      {/if}
      <div><Button>{m.copy_button()}</Button></div>
    </form>
  </section>
  <a
    class="standalone"
    href={resolve('/e/[public_id]/host', { public_id: page.params.public_id ?? '' })}
  >
    {m.edit_back()}
  </a>
</Page>

<style>
  section,
  .start,
  .guests {
    display: grid;
    gap: var(--space-3);
    min-inline-size: 0;
  }

  form {
    display: grid;
    gap: var(--space-5);
  }

  ul {
    display: grid;
    gap: var(--space-2);
    padding-inline-start: var(--space-5);
  }

  h3 {
    font-size: var(--text-md);
  }
</style>
