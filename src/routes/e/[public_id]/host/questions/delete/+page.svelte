<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import { questionLabel } from '#lib/question-text.ts';
  import Button from '#lib/ui/Button.svelte';
  import Notice from '#lib/ui/Notice.svelte';
  import Page from '#lib/ui/Page.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head>
  <title>{m.question_delete_title()}</title>
</svelte:head>

<Page>
  <h1>{m.question_delete_title()}</h1>
  <p><strong>{questionLabel(data.question)}</strong></p>
  {#if data.answers > 0}
    <Notice variant="error" focused={form !== null}>
      {m.question_answers({ count: data.answers })}
    </Notice>
  {/if}
  <p>{m.question_delete_text()}</p>
  <form method="POST" autocomplete="off">
    {#if data.answers > 0}<input type="hidden" name="warned" value="yes" />{/if}
    <Button variant="danger">{m.question_delete()}</Button>
  </form>
  <a
    class="standalone"
    href={resolve('/e/[public_id]/host/questions', { public_id: page.params.public_id ?? '' })}
  >
    {m.question_delete_back()}
  </a>
</Page>
