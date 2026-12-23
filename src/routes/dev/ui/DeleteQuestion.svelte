<script lang="ts">
  import { resolve } from '$app/paths';
  import { m } from '#lib/paraglide/messages.js';
  import Button from '#lib/ui/Button.svelte';
</script>

<p>{m.sample_dialog_text()}</p>
<form method="GET" action={resolve('/dev/ui')}>
  <Button variant="danger">{m.sample_danger()}</Button>
</form>
