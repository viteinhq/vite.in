<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';

  /** Until when guests should respond, and what no response means. */
  interface Props {
    deadline?: { date: string; silenceIsNo: boolean };
  }
  let { deadline }: Props = $props();
</script>

<p>
  {#if deadline}
    {m.host_deadline({ date: deadline.date })}
    {deadline.silenceIsNo ? m.host_silence_no() : m.host_silence_open()}
  {:else}
    {m.host_no_deadline()}
  {/if}
</p>
