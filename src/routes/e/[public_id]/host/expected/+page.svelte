<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { householdLabel, householdsPeople, problemText } from '#lib/expected-text.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import KeyFigure from '#lib/ui/KeyFigure.svelte';
  import ListRow from '#lib/ui/ListRow.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import TextField from '#lib/ui/TextField.svelte';
  import UnsavedNames from './UnsavedNames.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });
  const path = $derived(resolve('/e/[public_id]/host/expected', params));
  const personal = $derived(resolve('/e/[public_id]/host/personal', params));

  const done = {
    added: m.expected_added,
    changed: m.expected_changed,
    removed: m.expected_removed,
    gone: m.expected_gone,
    links_ended: m.expected_link_ended,
    links_ended_elsewhere: m.expected_link_ended_elsewhere,
    links_ended_only: m.expected_link_ended_only,
    // Only the other lists have these.
    confirmed: m.expected_changed,
    assigned: m.expected_changed,
    assigned_some: m.expected_changed,
    unassigned: m.expected_changed,
    not_listed: m.expected_changed,
    reminded: m.expected_changed,
    reminded_some: m.expected_changed
  };
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.expected_title()}</title>
</svelte:head>

<Page>
  <h1>{m.expected_title()}</h1>
  {#if data.done}
    <Notice variant={data.done === 'gone' ? 'info' : 'success'} focused>
      {done[data.done]()}
    </Notice>
  {/if}
  {#if !data.canExpect}
    <!-- Only after a form, the host does not expect it. -->
    <Notice focused={form !== null}>{m.expected_cancelled()}</Notice>
    <UnsavedNames text={form?.unsaved} />
  {:else if form?.used}
    <Notice focused>{m.expected_used()}</Notice>
  {/if}
  <p>{m.expected_intro()}</p>
  <a class="standalone" href={resolve('/e/[public_id]/host/personal', params)}>
    {m.links_title()}
  </a>
  {#if !data.isDraft}
    <div>
      <p>
        {m.expected_responses()}
        {#if data.size.people > 0}{m.expected_assign()}{/if}
      </p>
      <a class="standalone" href={resolve('/e/[public_id]/host/guests', params)}>
        {m.guests_open()}
      </a>
    </div>
  {/if}

  {#if data.size.people > 0}
    <KeyFigure
      figure={data.size.people}
      label={m.expected_people()}
      detail={householdsPeople(data.households)}
      others={[
        {
          figure: data.size.households,
          label: m.household_word({ count: data.size.households })
        }
      ]}
    />
  {:else}
    <p><strong>{m.expected_empty()}</strong></p>
  {/if}

  {#if data.canExpect}
    <div>
      <Button href="{path}/add">{m.expected_paste()}</Button>
    </div>
    <section>
      <h2>{m.expected_one()}</h2>
      <p>{m.expected_names_only()}</p>
      <form method="POST" autocomplete="off">
        <input type="hidden" name="key" value={form?.key ?? data.key} />
        <TextField
          label={m.expected_text()}
          hint={m.expected_one_hint()}
          name="household"
          value={form?.value}
          autofocus={form?.problem !== undefined}
          error={form?.problem && problemText(form.problem)}
          required
          autocomplete="off"
        />
        <div><Button variant="secondary">{m.expected_one_save()}</Button></div>
      </form>
    </section>
  {/if}

  {#if data.size.people > 0}
    <section>
      <h2>{m.expected_list()}</h2>
      <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
      <ul class="households" role="list">
        {#each data.households as { id, people, links, hasLinkPage } (id)}
          {@const label = householdLabel(people)}
          <ListRow title={label} detail={links ? m.expected_link_valid(links) : ''}>
            <div class="links">
              {#if data.canExpect}
                <a
                  class="standalone"
                  href="{path}/household?id={id}"
                  aria-label={m.expected_edit_one({ name: label })}
                >
                  {m.edit()}
                </a>
              {/if}
              {#if hasLinkPage}
                <a
                  class="standalone"
                  href="{personal}/household?id={id}"
                  aria-label={m.expected_link_one({ names: label })}
                >
                  {m.link_title()}
                </a>
              {/if}
              <a
                class="standalone"
                href="{path}/remove?id={id}"
                aria-label={m.expected_remove_one({ name: label })}
              >
                {m.expected_remove_short()}
              </a>
            </div>
          </ListRow>
        {/each}
      </ul>
      <!-- eslint-enable svelte/no-navigation-without-resolve -->
    </section>
    <section>
      <h2>{m.expected_export_title()}</h2>
      <p>{m.expected_export_text()}</p>
      <p><strong>{m.export_reminder()}</strong></p>
      <div>
        <Button variant="secondary" href={resolve('/e/[public_id]/host/expected/export', params)}>
          {m.expected_export_link()}
        </Button>
      </div>
    </section>
  {/if}
  <!-- For a draft, this leads on to its preview. -->
  <a class="standalone" href={resolve('/e/[public_id]/host', params)}>
    {data.isDraft ? m.questions_preview() : m.edit_back()}
  </a>
</Page>

<style>
  section,
  form {
    display: grid;
    gap: var(--space-3);
  }

  .households {
    border-block-start: var(--border) solid var(--color-line);
  }

  .links {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-4);
  }

  /* On a phone, they stand at the same place in every row. */
  @media (width < 40rem) {
    .links {
      flex-basis: 100%;
    }
  }
</style>
