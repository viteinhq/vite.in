<script lang="ts">
  import { enhance } from '$app/forms';

  interface Props {
    data: { link: string };
    form: { length: number } | null;
  }
  let { data, form }: Props = $props();
</script>

<p data-testid="link">{data.link}</p>
<form method="POST" use:enhance>
  <input name="name" aria-label="name" />
  <button>send</button>
</form>
<output>{form?.length}</output>
