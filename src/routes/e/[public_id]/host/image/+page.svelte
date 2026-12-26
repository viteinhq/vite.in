<script lang="ts">
  import { tick } from 'svelte';
  import { applyAction, enhance } from '$app/forms';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { firstProblem, showProblem } from '#lib/first-problem.ts';
  import { m } from '#lib/paraglide/messages.js';
  import { DEFAULT_FOCUS, isFocus, MAX_ALT, PICTURE_TYPES } from '#lib/picture.ts';
  import Button from '#lib/ui/Button.svelte';
  import Choice from '#lib/ui/Choice.svelte';
  import FileField from '#lib/ui/FileField.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import Picture from '#lib/ui/Picture.svelte';
  import TextField from '#lib/ui/TextField.svelte';
  import type { ActionData, PageProps, SubmitFunction } from './$types';

  let { data, form }: PageProps = $props();
  const { picture } = $derived(data);

  const KB = 1024;
  /** Such as `10 MB`. An instance without the setting of the image allows less than one. */
  const size = $derived(
    data.maxSize >= KB * KB
      ? `${Math.floor(data.maxSize / KB / KB)} MB`
      : `${Math.floor(data.maxSize / KB)} KB`
  );
  const problems = $derived(form?.problems);
  const isFirst = $derived(firstProblem(['picture', 'alt', 'focus'], problems));
  const pictureProblems = {
    missing: m.image_missing,
    large: () => m.image_large({ size }),
    format: m.image_format,
    heic: m.image_heic,
    pixels: m.image_pixels,
    unreadable: m.image_unreadable,
    slow: m.image_slow,
    busy: m.image_busy,
    storage: m.image_storage,
    connection: m.image_connection
  };

  let isSending = $state(false);

  /**
   * With scripts, the page stays, and with it everything that the host has entered, also the file.
   * So nothing is lost when the server has not read the form, or when no answer of the app arrives.
   */
  const upload: SubmitFunction = ({ action, formData, cancel }) => {
    if (isSending) {
      cancel();
      return;
    }
    isSending = true;
    return async ({ result, update }) => {
      let answer: ActionData = result.type === 'failure' ? (result.data ?? null) : null;
      // An error of the app has a status of its own. Without it, the network has failed, or something
      // in front of the app has answered, such as a proxy with its own limit for the size.
      const isLost = result.type === 'error' && result.status === undefined;
      if (isLost) {
        const picture = result.error.status === 413 ? 'large' : 'connection';
        answer = { problems: { picture } };
      }
      if (answer && !answer.values) {
        const [alt, focus] = [formData.get('alt'), formData.get('focus')];
        const values = {
          alt: typeof alt === 'string' ? alt : '',
          focus: isFocus(focus) ? focus : DEFAULT_FOCUS
        };
        Object.assign(answer, { values });
      }
      // Then the page no longer shows how things are.
      const refreshAll = Boolean(answer?.gone ?? answer?.closed);
      if (isLost && answer) {
        const location = action.pathname;
        await applyAction({ type: 'failure', status: 503, data: answer, location });
      } else await update({ reset: false, navigate: false, refreshAll });
      isSending = false;
      await tick();
      if (result.type === 'error' && !isLost) {
        // The page for errors has taken the place of the form, and with it the focus.
        const title = document.querySelector('h1');
        title?.setAttribute('tabindex', '-1');
        title?.focus();
      }
      if (!answer) return;
      // As in the page of the server, see `firstProblem`.
      const target = '.notice[tabindex], input[aria-invalid=true], [aria-invalid=true] input';
      document.querySelector<HTMLElement>(target)?.focus();
    };
  };
</script>

<svelte:head>
  <!-- Previews of a secret link show this, so it does not name the event. -->
  <title>{m.image_title()}</title>
</svelte:head>

<Page>
  <h1>{m.image_title()}</h1>
  {#if !data.editable && problems?.picture}
    <!-- There is no field that could show it. -->
    <Notice variant="error" focused>{pictureProblems[problems.picture]()}</Notice>
  {/if}
  {#if !data.editable}
    <!-- Only after a form, the host does not expect it. -->
    <Notice focused={form !== null && !problems?.picture}>
      {picture ? m.image_closed() : m.image_closed_none()}
    </Notice>
  {:else if form?.gone}
    <Notice variant="error" focused>{m.image_gone()}</Notice>
  {/if}

  <!-- After uploading and removing, the address leads here. `tabindex` lets it take the focus. -->
  <section id="picture" tabindex="-1" aria-labelledby="state">
    <p id="state">{picture ? m.image_shown() : m.image_none()}</p>
    {#if picture}
      <div
        class="frame"
        lang={data.invitationLocale}
        data-theme={data.invitationDesign.theme}
        data-variant={data.invitationDesign.variant}
      >
        <div class="place" data-surface="invite"><Picture {picture} /></div>
      </div>
    {/if}
  </section>

  {#if data.editable}
    <p>{m.image_intro()}</p>
    <!-- Another picture is another form, so the file that was sent is no longer chosen. -->
    {#key data.id}
      <form
        class="upload"
        method="POST"
        action="?/upload"
        enctype="multipart/form-data"
        autocomplete="off"
        {@attach showProblem}
        use:enhance={upload}
      >
        {#if data.id}<input type="hidden" name="id" value={data.id} />{/if}
        <FileField
          label={picture ? m.image_file_other() : m.image_file()}
          hint={picture ? m.image_replace_hint({ size }) : m.image_file_hint({ size })}
          name="picture"
          accept={PICTURE_TYPES}
          maxSize={data.maxSize}
          tooLarge={m.image_large({ size })}
          required={!picture}
          autofocus={isFirst('picture')}
          error={problems?.picture && pictureProblems[problems.picture]()}
        />
        <TextField
          label={m.image_alt()}
          hint={m.image_alt_hint()}
          name="alt"
          value={form?.values?.alt ?? picture?.alt ?? ''}
          autofocus={isFirst('alt')}
          error={problems?.alt && m.image_alt_problem()}
          maxlength={2 * MAX_ALT}
          autocomplete="off"
        />
        <Choice
          legend={m.image_focus()}
          hint={m.image_focus_hint()}
          name="focus"
          value={form?.values?.focus ?? picture?.focus ?? DEFAULT_FOCUS}
          options={[
            { value: 'top', label: m.image_focus_top() },
            { value: 'center', label: m.image_focus_center() },
            { value: 'bottom', label: m.image_focus_bottom() }
          ]}
          autofocus={isFirst('focus')}
          error={problems?.focus && m.image_focus_problem()}
        />
        <Button busy={isSending}>{picture ? m.image_save() : m.image_upload()}</Button>
      </form>
    {/key}
  {/if}

  {#if picture}
    <form class="remove" method="POST" action="?/remove">
      <input type="hidden" name="id" value={data.id} />
      <p>{m.image_remove_text()}</p>
      <Button variant="danger">{m.image_remove()}</Button>
    </form>
  {/if}

  <!-- For a draft, this leads on to its preview. -->
  <a
    class="standalone"
    href={resolve('/e/[public_id]/host', { public_id: page.params.public_id ?? '' })}
  >
    {data.isDraft ? m.questions_preview() : m.edit_back()}
  </a>
</Page>

<style>
  section,
  form {
    display: grid;
    gap: var(--space-5);
  }

  section {
    gap: var(--space-3);
    /* Leaves room for the heading above. */
    scroll-margin-block-start: calc(2 * var(--space-12));
  }

  .frame,
  .place,
  section {
    min-inline-size: 0;
  }

  /* The surface of the invitation around the picture, as in the template. */
  .place {
    display: grid;
    justify-items: center;
    padding: var(--space-5);
  }

  .remove {
    justify-items: start;
    gap: var(--space-3);
  }
</style>
