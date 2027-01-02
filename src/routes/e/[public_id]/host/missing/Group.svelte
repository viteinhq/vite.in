<script lang="ts">
  import { enhance } from '$app/forms';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { householdLabel } from '#lib/expected-text.ts';
  import { m } from '#lib/paraglide/messages.js';
  import type { Locale } from '#lib/paraglide/runtime.js';
  import { RESPONSE_LABELS } from '#lib/response.ts';
  import { leaksSecretLink, whatsAppLink } from '#lib/share.ts';
  import Button from '#lib/ui/Button.svelte';
  import Checkbox from '#lib/ui/Checkbox.svelte';
  import Message from '../Message.svelte';
  import type { PageData, SubmitFunction } from './$types';

  /** Households in the same situation, with one text for all of them. */
  interface Props extends Omit<PageData['groups'][number], 'text'> {
    text?: string;
    /** What the host has made of the text. */
    changed?: string;
    silenceIsNo: boolean;
    isReinstated: boolean;
    invitation: string;
    invitationLocale: Locale;
    token: string;
    mark: SubmitFunction;
    isSending: boolean;
  }
  let {
    group,
    total,
    text: message,
    changed = $bindable(),
    households,
    loose,
    moreLoose,
    isClosed,
    onlyPersonal,
    canMark,
    silenceIsNo,
    isReinstated,
    invitation,
    invitationLocale,
    token,
    mark,
    isSending
  }: Props = $props();
  const params = $derived({ public_id: page.params.public_id ?? '' });
  const guests = $derived(resolve('/e/[public_id]/host/guests', params));
  const personal = $derived(resolve('/e/[public_id]/host/personal', params));

  const heading = $derived(
    {
      open: m.missing_open,
      probable: m.missing_probable,
      maybe: m.missing_maybe,
      unconfirmed: m.missing_unconfirmed
    }[group]({ count: total })
  );
  const about = $derived(
    {
      open: m.missing_open_text,
      probable: m.missing_probable_text,
      maybe: m.missing_maybe_text,
      unconfirmed: isReinstated ? m.missing_reinstated_text : m.missing_moved_text
    }[group]()
  );
  const label = $derived(
    {
      open: m.missing_text_open,
      // Has no text.
      probable: m.missing_text_open,
      maybe: m.missing_text_maybe,
      unconfirmed: m.missing_text_unconfirmed
    }[group]()
  );

  /** Without a text of the app, there is nothing to remind of. What the host has written waits. */
  const text = $derived(message === undefined ? undefined : (changed ?? message));
  /** The same for all rows. Missing while the text contains a secret link. */
  const link = $derived(
    text === undefined || leaksSecretLink(text, token) ? undefined : whatsAppLink(text, invitation)
  );

  /** A form has at most 100 fields. So a long list has several forms, each with its own button. */
  const ROWS = 50;
  const parts = $derived(
    Array.from({ length: Math.ceil(households.length / ROWS) }, (_, index) =>
      households.slice(index * ROWS, (index + 1) * ROWS)
    )
  );
</script>

{#snippet remind(names: string, canAct: boolean, isInset = false)}
  {#if message !== undefined && !canAct}
    <p class={['about', 'remind', { inset: isInset }]}>{m.missing_by_host()}</p>
  {:else if link}
    <!-- eslint-disable svelte/no-navigation-without-resolve -- leads to WhatsApp -->
    <a
      class={['standalone', 'remind', { inset: isInset }]}
      href={link}
      rel="noreferrer"
      aria-label={m.missing_whatsapp_one({ names })}
    >
      {m.missing_whatsapp()}
    </a>
    <!-- eslint-enable svelte/no-navigation-without-resolve -->
  {/if}
{/snippet}

{#snippet rows(part: typeof households)}
  <ul role="list">
    {#each part as household (household.id)}
      {@const names = householdLabel(household.people)}
      <li>
        <div class="who">
          {#if !canMark}
            <strong>{names}</strong>
          {:else}
            <Checkbox label={names} name="household" value={household.id} />
          {/if}
          <div class={['details', { inset: canMark }]}>
            {#if group === 'open' && silenceIsNo}<p>{m.missing_silence()}</p>{/if}
            {#if household.isOneOfSeveral}<p class="hint">{m.missing_several()}</p>{/if}
            {#each household.answers as { id, guestName, status } (id)}
              <p class="answer">
                <span>
                  {m.missing_answer({ name: guestName, status: RESPONSE_LABELS[status]() })}
                </span>
                {#if group === 'probable'}
                  <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
                  <a
                    class="standalone"
                    href="{guests}/assign?id={id}"
                    aria-label={m.missing_assign_one({ name: guestName })}
                  >
                    {m.missing_assign()}
                  </a>
                  <!-- eslint-enable svelte/no-navigation-without-resolve -->
                {/if}
              </p>
            {/each}
            {#if household.more > 0}<p>{m.missing_answers_more({ count: household.more })}</p>{/if}
            {#if household.reminded}<p>{m.missing_reminded({ time: household.reminded })}</p>{/if}
          </div>
        </div>
        <div class="reminders">
          {@render remind(names, household.canAct, true)}
          {#if household.isPersonal}
            <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
            <a
              class="standalone remind inset"
              href="{personal}/household?id={household.id}&for=reminder"
              aria-label={m.link_remind_one({ names })}
            >
              {m.link_remind()}
            </a>
            <!-- eslint-enable svelte/no-navigation-without-resolve -->
          {/if}
        </div>
      </li>
    {/each}
  </ul>
{/snippet}

<section>
  <h2>{heading}</h2>
  <p>{about}</p>
  {#if onlyPersonal}<p>{m.missing_personal_only()}</p>{/if}
  {#if isClosed}
    <p>{group === 'open' ? m.missing_closed_open() : m.missing_closed_maybe()}</p>
  {/if}
  {#if message !== undefined}
    <Message
      {...{ label, invitation, message, token }}
      locale={invitationLocale}
      bind:changed
      canBeCopied
      hasWhatsApp={false}
      rows={5}
    />
    <p class="about">{m.missing_whatsapp_hint()}</p>
  {/if}
  {#each parts as part, index (index)}
    {#if !canMark}
      {@render rows(part)}
    {:else}
      <form method="POST" autocomplete="off" use:enhance={mark}>
        {@render rows(part)}
        <div><Button variant="secondary" busy={isSending}>{m.missing_mark()}</Button></div>
      </form>
    {/if}
  {/each}
  {#if loose.length > 0}
    <h3>{m.missing_loose()}</h3>
    <p class="about">{m.missing_loose_text()}</p>
    <ul role="list">
      {#each loose as { id, guestName, status, canAct } (id)}
        <li>
          <div class="who">
            <strong>{guestName}</strong>
            {#if group === 'unconfirmed'}<p class="about">{RESPONSE_LABELS[status]()}</p>{/if}
          </div>
          {@render remind(guestName, canAct)}
        </li>
      {/each}
    </ul>
    {#if moreLoose > 0}
      <p>{m.missing_loose_more({ count: moreLoose })}</p>
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
      <a class="standalone" href={guests}>{m.guests_open()}</a>
    {/if}
  {/if}
</section>

<style>
  section,
  form {
    display: grid;
    gap: var(--space-3);
    min-inline-size: 0;
  }

  ul {
    border-block-start: var(--border) solid var(--color-line);
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-4);
    padding-block: var(--space-2);
    border-block-end: var(--border) solid var(--color-line);
  }

  .reminders {
    display: grid;
    gap: var(--space-1);
  }

  .who {
    flex: 1 1 var(--column-row);
    min-inline-size: 0;
  }

  strong,
  .hint {
    font-weight: var(--weight-strong);
  }

  .details,
  .about {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }

  .details .hint {
    color: var(--color-text);
  }

  /* Below the text of the checkbox. */
  .inset {
    padding-inline-start: calc(var(--target) + var(--space-3));
  }

  .answer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--space-4);
  }

  .answer span {
    min-inline-size: 0;
  }

  h3 {
    margin-block-start: var(--space-2);
    font-size: var(--text-md);
  }

  /* Beside the name when there is room. */
  @media (width >= 40rem) {
    .remind.inset {
      padding-inline-start: 0;
    }
  }
</style>
