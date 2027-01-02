<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { householdLabel, personLabel } from '#lib/expected-text.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Checkbox from '#lib/ui/Checkbox.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const path = $derived(
    resolve('/e/[public_id]/host/expected', { public_id: page.params.public_id ?? '' })
  );
  const { person, people } = $derived(data);
  const title = $derived(person ? m.expected_remove_person_title() : m.expected_remove_title());
  const rest = $derived(people.filter(({ id }) => id !== person?.id));
</script>

<svelte:head>
  <title>{title}</title>
</svelte:head>

<Page>
  <h1>{title}</h1>
  <div>
    <p><strong>{person ? personLabel(person) : householdLabel(people)}</strong></p>
    {#if person && rest.length > 0}
      <p>{m.expected_remove_rest({ names: householdLabel(rest) })}</p>
    {/if}
  </div>
  {#if form?.outdated}
    <Notice variant="error" focused>
      {m.expected_remove_stale()}
      {#if data.links && form.revokes === data.household}{m.expected_link_not_yet()}{/if}
    </Notice>
  {/if}
  <p>
    {m.expected_remove_text()}
    {#if data.hasResponses}{m.expected_remove_assigned()}{/if}
    {#if data.links === 'end'}{m.expected_link_ends()}{/if}
  </p>
  <form method="POST" autocomplete="off">
    <input type="hidden" name="state" value={data.state} />
    <input type="hidden" name="household" value={data.household} />
    {#if data.links === 'stay'}
      <p>{m.expected_link_stays()}</p>
      <Checkbox
        label={m.expected_link_revoke()}
        hint={m.expected_link_revoke_hint()}
        name="revoke"
        checked={form?.revokes === data.household}
      />
    {/if}
    <Button variant="danger">
      {person ? m.expected_remove_person() : m.expected_remove()}
    </Button>
  </form>
  <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
  {#if !person && people.length > 1}
    <section>
      <h2>{m.expected_remove_single()}</h2>
      <ul role="list">
        {#each people as one (one.id)}
          <li>
            <a class="standalone" href="{path}/remove?person={one.id}">
              {m.expected_remove_one({ name: personLabel(one) })}
            </a>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
  <a class="standalone" href={path}>{m.delete_cancel()}</a>
  <!-- eslint-enable svelte/no-navigation-without-resolve -->
</Page>

<style>
  form {
    display: grid;
    justify-items: start;
    gap: var(--space-4);
  }
</style>
