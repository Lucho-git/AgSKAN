<!-- src/lib/components/admin/RealtimeUsageModal.svelte -->
<!-- Where one client's live map data cost comes from. -->
<script lang="ts">
  import { onMount } from "svelte"
  import Icon from "@iconify/svelte"
  import { X } from "lucide-svelte"
  import AdminColumnChart from "$lib/components/admin/AdminColumnChart.svelte"
  import { adminCostsApi, type UsageDay } from "$lib/api/adminCostsApi"
  import { formatDate } from "$lib/utils/adminFormat"
  import {
    busiestDay,
    dailyColumns,
    formatMessages,
    usageByMap,
    usageByMonth,
    usageCost,
    usageTotal,
    weeklyColumns,
  } from "$lib/utils/adminUsage"

  export let userId: string
  export let name: string
  export let onClose: () => void

  const RANGES = [
    { key: "days", label: "30 days" },
    { key: "weeks", label: "Past year" },
  ] as const

  let rows: UsageDay[] | null = null
  let error = ""
  let range: (typeof RANGES)[number]["key"] = "days"
  let closeButton: HTMLButtonElement

  async function load() {
    error = ""
    try {
      rows = await adminCostsApi.realtimeUsageDetail(userId)
    } catch (err: any) {
      error = err?.message || "Couldn't load their live map data"
    }
  }

  onMount(() => {
    const opener = document.activeElement as HTMLElement | null
    closeButton.focus()
    load()
    return () => opener?.focus?.()
  })

  $: total = usageTotal(rows ?? [])
  $: busiest = busiestDay(rows ?? [])
  $: months = usageByMonth(rows ?? [])
  $: maps = usageByMap(rows ?? [])
  $: tables = [
    { heading: "Month", groups: months },
    ...(maps.length > 1 ? [{ heading: "Map", groups: maps }] : []),
  ]
  $: trailShare = total.messages
    ? Math.round((total.trail / total.messages) * 100)
    : 0
</script>

<svelte:window on:keydown={(e) => e.key === "Escape" && onClose()} />

<!-- Extra room at the bottom keeps it clear of the menu bar on small screens. -->
<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
<div
  class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 pb-20 font-inter backdrop-blur-sm lg:pb-4"
  on:click|self={onClose}
>
  <div
    class="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-base-100 shadow-2xl"
    role="dialog"
    aria-modal="true"
    aria-labelledby="realtime-usage-title"
  >
    <div class="flex items-center justify-between gap-3 px-5 py-4">
      <div class="flex min-w-0 items-center gap-3">
        <div
          class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-base-content/10"
        >
          <Icon
            icon="solar:chart-2-bold-duotone"
            width="18"
            height="18"
            class="text-base-content"
          />
        </div>
        <div class="min-w-0">
          <h4
            id="realtime-usage-title"
            class="text-base font-semibold text-contrast-content"
          >
            Live map data
          </h4>
          <p class="truncate text-xs text-contrast-content/60">{name}</p>
        </div>
      </div>
      <button
        type="button"
        class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full transition-colors hover:bg-base-200"
        bind:this={closeButton}
        on:click={onClose}
        aria-label="Close"
      >
        <X class="h-4 w-4 text-contrast-content/60" />
      </button>
    </div>

    <div
      class="min-h-0 space-y-5 overflow-y-auto border-t border-base-300 px-5 py-4 text-xs"
    >
      {#if error}
        <p class="text-sm text-error" role="alert">{error}</p>
        <button
          type="button"
          class="btn btn-xs border-base-300 bg-base-100 hover:bg-base-200"
          on:click={load}>Try again</button
        >
      {:else if rows === null}
        <p class="py-16 text-center text-contrast-content/60" role="status">
          Loading…
        </p>
      {:else if !busiest}
        <p class="py-16 text-center text-contrast-content/60">
          No live map data yet.
        </p>
      {:else}
        <dl class="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
          <div>
            <dt class="text-contrast-content/60">
              Since {formatDate(rows[0].day)}
            </dt>
            <dd
              class="text-lg font-semibold tabular-nums text-contrast-content"
            >
              {usageCost(total.messages)}
            </dd>
          </div>
          <div>
            <dt class="text-contrast-content/60">Messages</dt>
            <dd
              class="text-lg font-semibold tabular-nums text-contrast-content"
            >
              {formatMessages(total.messages)}
            </dd>
          </div>
          <div>
            <dt class="text-contrast-content/60">
              Busiest, {formatDate(busiest.day)}
            </dt>
            <dd
              class="text-lg font-semibold tabular-nums text-contrast-content"
            >
              {usageCost(busiest.messages)}
            </dd>
          </div>
          <div>
            <dt class="text-contrast-content/60">Most people in a day</dt>
            <dd
              class="text-lg font-semibold tabular-nums text-contrast-content"
            >
              {total.people ?? "Not known"}
            </dd>
          </div>
        </dl>

        <section>
          <div class="mb-2 flex items-center justify-between gap-3">
            <h5 class="font-semibold text-contrast-content">
              Messages {range === "days" ? "each day" : "each week"}
            </h5>
            <div class="flex gap-1" role="group" aria-label="Time shown">
              {#each RANGES as option}
                <button
                  type="button"
                  class="rounded-lg px-2.5 py-1 font-medium {range ===
                  option.key
                    ? 'bg-base-content text-base-100'
                    : 'text-contrast-content/70 hover:bg-base-200'}"
                  aria-pressed={range === option.key}
                  on:click={() => (range = option.key)}>{option.label}</button
                >
              {/each}
            </div>
          </div>
          {#key range}
            <AdminColumnChart
              label="Live map messages"
              series={[
                { name: "Positions", class: "bg-primary" },
                { name: "Trail points", class: "bg-info" },
              ]}
              columnHeading={range === "days" ? "Day" : "Week"}
              columns={range === "days"
                ? dailyColumns(rows, formatDate)
                : weeklyColumns(rows, formatDate)}
              format={formatMessages}
              height={120}
            />
          {/key}
        </section>

        {#each tables as table}
          <table class="w-full text-left">
            <thead class="text-contrast-content/60">
              <tr>
                <th class="py-1 pr-3 font-medium">{table.heading}</th>
                <th class="py-1 pr-3 text-right font-medium">Positions</th>
                <th class="py-1 pr-3 text-right font-medium">Trail points</th>
                <th class="py-1 text-right font-medium">Cost</th>
              </tr>
            </thead>
            <tbody>
              {#each table.groups as group}
                <tr
                  class="border-t border-base-300 tabular-nums text-contrast-content"
                >
                  <td class="break-words py-1.5 pr-3">{group.name}</td>
                  <td class="py-1.5 pr-3 text-right"
                    >{formatMessages(group.messages - group.trail)}</td
                  >
                  <td class="py-1.5 pr-3 text-right"
                    >{formatMessages(group.trail)}</td
                  >
                  <td class="py-1.5 text-right font-medium"
                    >{usageCost(group.messages)}</td
                  >
                </tr>
              {/each}
            </tbody>
          </table>
        {/each}

        <p class="text-contrast-content/60">
          Trail points are {trailShare}% of it. Every message goes to everyone
          on the map, so more people cost a lot more. People counts anyone who
          used the map that day, not paid seats. These are estimates, at US$2.50
          a million messages and A$1.50 to US$1.
        </p>
      {/if}
    </div>
  </div>
</div>
