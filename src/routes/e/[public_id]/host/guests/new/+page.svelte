<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { householdLabel } from '#lib/expected-text.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Select from '#lib/ui/Select.svelte';
  import DateMoved from '../../../DateMoved.svelte';
  import GuestForm from '../GuestForm.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const path = $derived(
    resolve('/e/[public_id]/host/guests', { public_id: page.params.public_id ?? '' })
  );
  /** What the form is about: after it was sent, only its own field counts. */
  const wanted = $derived(form ? form.household : data.chosen);
  const household = $derived(data.open.find(({ value }) => value === wanted));
  /** The household has changed, or has a response by now. The form goes on without it. */
  const isTaken = $derived(Boolean(wanted) && !household);
</script>

<svelte:head>
  <title>{m.guest_add()}</title>
</svelte:head>

<Page>
  <h1>{m.guest_add()}</h1>
  {#if data.cancelled}
    <!-- Only after a form, the host does not expect it. -->
    <Notice focused={form !== null}>{m.guests_cancelled()}</Notice>
  {:else}
    {#if form?.reason === 'full'}
      <Notice variant="error" focused>{m.guest_full()}</Notice>
    {:else if form?.reason === 'different'}
      <Notice focused>{m.guest_used()}</Notice>
    {:else if form?.reason === 'moved'}
      <DateMoved when={data.when} host />
    {/if}
    {#if isTaken}
      <Notice variant="error" focused>{m.guest_household_taken()}</Notice>
    {:else if !form && data.isMissing}
      <Notice focused>
        {data.open.length > 0 ? m.guest_household_missing() : m.guest_household_missing_all()}
      </Notice>
    {/if}
    <p>{m.guest_add_intro()}</p>
    <!-- Once something is entered, another household would replace it. -->
    {#if household}
      <div>
        <p>
          <strong>{m.guest_household_chosen({ names: householdLabel(household.people) })}</strong>
        </p>
        {#if !form}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
          <a class="standalone" href="{path}/new" data-sveltekit-reload>
            {m.guest_household_drop()}
          </a>
        {/if}
      </div>
    {:else if data.open.length > 0 && !form}
      <form class="household" autocomplete="off" data-sveltekit-reload>
        <Select
          label={m.guest_household()}
          hint={m.guest_household_hint()}
          name="household"
          value=""
          options={data.open.map(({ id, people }) => ({
            value: id,
            label: householdLabel(people)
          }))}
          required
        />
        <div><Button variant="secondary">{m.guest_household_use()}</Button></div>
      </form>
    {/if}
    <GuestForm
      values={form?.values ?? data.values}
      problems={form?.problems}
      submitLabel={m.guest_add()}
    >
      <input type="hidden" name="key" value={form?.key ?? data.key} />
      <input type="hidden" name="date_state" value={form?.dateOf ?? data.dateState} />
      {#if household}<input type="hidden" name="household" value={household.value} />{/if}
    </GuestForm>
  {/if}
  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
  <a class="standalone" href={path}>{m.guests_back()}</a>
</Page>

<style>
  .household {
    display: grid;
    gap: var(--space-3);
    padding-block-end: var(--space-5);
    border-block-end: var(--border) solid var(--color-line);
  }
</style>
