<script lang="ts">
  import { formatEventDate, formatEventTime } from '#lib/event-time.ts';
  import { m } from '#lib/paraglide/messages.js';
  import { getLocale } from '#lib/paraglide/runtime.js';

  interface Props {
    data: { title: string; startsAt: Date; timezone: string };
  }
  let { data }: Props = $props();
</script>

<h1>{data.title}</h1>
<p data-testid="frame">
  {formatEventDate(data.startsAt, data.timezone, getLocale())}
  {formatEventTime(data.startsAt, data.timezone, getLocale())}
  {m.guest_count({ count: 1 })}
  {m.guest_count({ count: 2 })}
</p>
