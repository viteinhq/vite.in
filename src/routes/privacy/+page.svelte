<script lang="ts">
  import { BRAND_NAME } from '#lib/brand.ts';
  import OperatorContact from '#lib/OperatorContact.svelte';
  import { m } from '#lib/paraglide/messages.js';
  import Page from '#lib/ui/Page.svelte';
  import type { PageProps } from './$types';

  // Every sentence is about something that the app does. A change of the app that makes one of them
  // wrong has to change it here, too. `tests/security/privacy.test.ts` compares what it can.
  let { data }: PageProps = $props();

  const brand = BRAND_NAME;
  const cookies = $derived([
    { name: data.cookies.host, purpose: m.cookie_host(), time: m.cookie_until_deleted() },
    { name: data.cookies.guest, purpose: m.cookie_guest(), time: m.cookie_until_deleted() },
    { name: data.cookies.personal, purpose: m.cookie_personal(), time: m.cookie_until_deleted() },
    { name: data.cookies.draft, purpose: m.cookie_draft(), time: m.cookie_until_closed() },
    { name: data.cookies.done, purpose: m.cookie_done(), time: m.cookie_one_minute() },
    { name: data.cookies.locale, purpose: m.cookie_locale(), time: m.cookie_days({ days: 400 }) },
    {
      name: data.cookies.invitationLocale,
      purpose: m.cookie_invitation_locale(),
      time: m.cookie_days({ days: 400 })
    },
    { name: data.cookies.create, purpose: m.cookie_create(), time: m.cookie_days({ days: 30 }) }
  ]);
</script>

<svelte:head>
  <title>{m.privacy_title()}</title>
</svelte:head>

{#snippet list(items: string[])}
  <ul>
    {#each items as item (item)}<li>{item}</li>{/each}
  </ul>
{/snippet}

<Page>
  <h1>{m.privacy_title()}</h1>
  <p>{m.privacy_intro({ brand })}</p>

  <section>
    <h2>{m.privacy_operator()}</h2>
    {#if data.operator}
      <div>
        <p>{data.operator.name}</p>
        <OperatorContact operator={data.operator} />
      </div>
    {:else}
      <p>{m.privacy_operator_unknown()}</p>
    {/if}
  </section>

  <section>
    <h2>{m.privacy_stored()}</h2>
    <h3>{m.privacy_guest()}</h3>
    {@render list([
      m.privacy_guest_answer(),
      m.privacy_guest_age(),
      m.privacy_guest_companions(),
      m.privacy_guest_note(),
      m.privacy_guest_questions(),
      m.privacy_guest_times()
    ])}
    <p>{m.privacy_guest_no()}</p>
    <p>{m.privacy_guest_by_host()}</p>
    <p>{m.privacy_expected()} {m.privacy_guest_assigned()} {m.privacy_guest_personal()}</p>
    <p>{m.privacy_expected_copied()}</p>
    <h3>{m.privacy_host()}</h3>
    {@render list([
      m.privacy_host_event(),
      m.privacy_host_expected(),
      m.privacy_host_picture(),
      m.privacy_host_preview(),
      m.privacy_host_previous(),
      m.privacy_host_cancelled(),
      m.privacy_host_times()
    ])}
    <h3>{m.privacy_never()}</h3>
    <p>{m.privacy_never_text({ brand })}</p>
  </section>

  <section>
    <h2>{m.privacy_seen()}</h2>
    {@render list([
      m.privacy_seen_response(),
      m.privacy_seen_link(),
      m.privacy_seen_personal(),
      m.privacy_seen_expected(),
      m.privacy_seen_invitation(),
      m.privacy_seen_draft(),
      m.privacy_seen_operator()
    ])}
  </section>

  <section>
    <h2>{m.privacy_deleted()}</h2>
    {@render list([
      m.privacy_deleted_event({ count: data.retentionDays }),
      m.privacy_deleted_draft(),
      m.privacy_deleted_guest(),
      m.privacy_deleted_host()
    ])}
  </section>

  <section>
    <h2>{m.privacy_cookies()}</h2>
    <p>{m.privacy_cookies_text()}</p>
    <dl>
      {#each cookies as { name, purpose, time } (name)}
        <dt><code>{name}</code></dt>
        <dd>
          <p>{purpose}</p>
          <p class="time">{time}</p>
        </dd>
      {/each}
    </dl>
  </section>

  <section>
    <h2>{m.privacy_unknown()}</h2>
    <p>{m.privacy_unknown_text({ brand })}</p>
    {@render list([
      m.privacy_unknown_logs(),
      m.privacy_unknown_backups(),
      m.privacy_unknown_files({ brand }),
      m.privacy_unknown_services(),
      ...(data.poweredBy ? [m.privacy_unknown_project({ note: m.powered_by({ brand }) })] : [])
    ])}
  </section>
</Page>

<style>
  section {
    display: grid;
    gap: var(--space-3);
    min-inline-size: 0;
    margin-block-start: var(--space-4);
    padding-block-start: var(--space-4);
    border-block-start: var(--rule) solid var(--color-line);
  }

  h3 {
    margin-block-start: var(--space-2);
    font-size: var(--text-md);
  }

  ul {
    display: grid;
    gap: var(--space-2);
    padding-inline-start: var(--space-5);
  }

  dt {
    padding-block-start: var(--space-3);
    border-block-start: var(--border) solid var(--color-line);
    font-weight: var(--weight-strong);
  }

  dd {
    padding-block-end: var(--space-3);
  }

  .time {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }
</style>
