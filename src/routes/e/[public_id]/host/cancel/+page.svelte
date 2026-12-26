<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { firstProblem, showProblem } from '#lib/first-problem.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import TextArea from '#lib/ui/TextArea.svelte';
  import Facts from '../../Facts.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const isFirst = $derived(firstProblem(['message'], { message: form?.reason === 'long' }));
  const title = $derived(data.cancelled ? m.reinstate_title() : m.cancel_title());
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{title}</title>
</svelte:head>

<Page>
  <h1>{title}</h1>
  {#if form?.reason === 'already'}
    <Notice focused>
      <p>{m.cancel_already()}</p>
      {#if data.message}<p class="message">{data.message}</p>{/if}
    </Notice>
  {/if}
  {#if form?.message && !data.canCancel}
    <div>
      <p>{m.edit_not_stored()} {m.edit_entered()}:</p>
      <p class="message">{form.message}</p>
    </div>
  {/if}
  <p><strong>{data.facts.title}</strong></p>
  <Facts facts={data.facts} />
  {#if data.canCancel}
    <p>{m.cancel_text()}</p>
    <p><strong>{m.tell_nobody_yet()}</strong></p>
    <form method="POST" action="?/cancel" autocomplete="off" {@attach showProblem}>
      <!-- Without `maxlength`: it would cut off the text while somebody pastes it. -->
      <TextArea
        label={m.cancel_message()}
        hint={m.cancel_message_hint()}
        name="message"
        value={form?.message}
        rows={4}
        autofocus={isFirst('message')}
        error={form?.reason === 'long' ? m.cancel_message_problem() : undefined}
      />
      <Button variant="danger">{m.cancel_button()}</Button>
    </form>
  {:else if data.canReinstate}
    <p>{m.reinstate_text()}</p>
    <p><strong>{m.tell_nobody_yet()}</strong></p>
    <form method="POST" action="?/reinstate">
      <Button>{m.reinstate_button()}</Button>
    </form>
  {:else}
    <!-- Only after a form, the host does not expect it. -->
    <Notice focused={form !== null}>
      {data.cancelled ? m.reinstate_over() : m.cancel_over()}
    </Notice>
  {/if}
  <a
    class="standalone"
    href={resolve('/e/[public_id]/host', { public_id: page.params.public_id ?? '' })}
  >
    {m.cancel_back()}
  </a>
</Page>

<style>
  form {
    display: grid;
    gap: var(--space-5);
    justify-items: start;
  }

  form > :global(.field) {
    inline-size: 100%;
  }

  .message {
    margin-block-start: var(--space-2);
    white-space: pre-line;
  }
</style>
