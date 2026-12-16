<!-- src/lib/components/admin/AdminMonthStrip.svelte -->
<!-- Days used in each month since May 2024, as one row of heat cells. -->
<script lang="ts">
  import { monthHeatClass, monthHistory } from "$lib/utils/adminFarms"

  export let days: Record<string, number>
  export let height = "h-4"

  const monthName = (key: string) =>
    new Date(`${key}-01`).toLocaleDateString("en-AU", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    })

  $: months = monthHistory(days)
</script>

<div class="flex gap-px {height}" aria-hidden="true">
  {#each months as m (m.key)}
    <span
      class="flex-1 rounded-[1px] {monthHeatClass(m.days)} {m.key.endsWith(
        '-01',
      )
        ? 'ml-1'
        : ''}"
      title="{monthName(m.key)}: {m.days
        ? `used ${m.days} day${m.days === 1 ? '' : 's'}`
        : 'not used'}"
    ></span>
  {/each}
</div>
