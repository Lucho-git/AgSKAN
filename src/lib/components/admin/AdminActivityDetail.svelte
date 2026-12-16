<!-- src/lib/components/admin/AdminActivityDetail.svelte -->
<!-- Expanded row of the admin Activity tab: the whole year, day by day. -->
<script lang="ts">
  import type { BillingClient } from "$lib/api/adminBillingApi"
  import {
    HEAT,
    WEEKS,
    firstWeek,
    heatClass,
    monthlyUse,
    toDay,
    type ClientActivity,
    type SeasonUse,
  } from "$lib/utils/adminActivity"
  import { formatDate } from "$lib/utils/adminFormat"

  export let client: BillingClient
  export let activity: ClientActivity

  const DAY_MS = 24 * 60 * 60 * 1000
  const now = Date.now()
  const start = firstWeek(now)
  const today = toDay(now)

  let hovered = ""

  // Down each week, then across, so the grid fills by column.
  const cells = Array.from({ length: WEEKS * 7 }, (_, i) =>
    toDay(start + i * DAY_MS),
  )
  const monthLabels = Array.from({ length: WEEKS }, (_, week) => {
    const days = cells.slice(week * 7, week * 7 + 7)
    const first = days.find((d) => d.endsWith("-01"))
    return first ? monthName(first, "short") : ""
  })

  function monthName(day: string, month: "short" | "long"): string {
    return new Date(day).toLocaleDateString("en-AU", { month, timeZone: "UTC" })
  }

  function people(n: number): string {
    return `${n} ${n === 1 ? "person" : "people"}`
  }

  function seasonText(s: SeasonUse): string {
    if (s.beforeJoined) return "Not a client yet"
    if (!s.days) return "No use logged"
    return `${s.days} day${s.days === 1 ? "" : "s"}, up to ${people(s.peak)}`
  }

  $: months = monthlyUse(activity.days, now)
</script>

<div class="space-y-3 px-3 py-3 text-xs">
  <dl
    class="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4 [&_dd]:text-contrast-content [&_dt]:text-contrast-content/60"
  >
    <div>
      <dt>Days used, past year</dt>
      <dd>{activity.daysUsed}</dd>
    </div>
    <div>
      <dt>Average on those days</dt>
      <dd>
        {activity.daysUsed
          ? `${activity.average.toFixed(1)} people`
          : "No use logged"}
      </dd>
    </div>
    <div>
      <dt>Peak in one day</dt>
      <dd>
        {activity.peakDate
          ? `${people(activity.peak)}, ${formatDate(activity.peakDate)}`
          : "No use logged"}
      </dd>
    </div>
    <div>
      <dt>Different people, past year</dt>
      <dd>
        {activity.people}{#if client.subscription}, on {client.subscription
            .seats}
          {client.subscription.seats === 1 ? "seat" : "seats"}{/if}
      </dd>
    </div>
    <div>
      <dt>{activity.seeding.label}</dt>
      <dd>{seasonText(activity.seeding)}</dd>
    </div>
    <div>
      <dt>{activity.harvest.label}</dt>
      <dd>{seasonText(activity.harvest)}</dd>
    </div>
    <div>
      <dt>Joined</dt>
      <dd>{formatDate(activity.joined)}</dd>
    </div>
    <div>
      <dt>Last sign-in</dt>
      <dd>{formatDate(activity.lastSignIn)}</dd>
    </div>
  </dl>

  <div>
    <h3 class="text-xs font-semibold text-contrast-content">
      People using it each day
    </h3>
    <div
      class="mt-1.5 grid"
      style="grid-template-columns:repeat({WEEKS},minmax(0,1fr))"
      aria-hidden="true"
    >
      {#each monthLabels as label}
        <span
          class="h-3.5 whitespace-nowrap text-[10px] leading-none text-contrast-content/60"
          >{label}</span
        >
      {/each}
    </div>
    <!-- svelte-ignore a11y-no-static-element-interactions -->
    <div
      class="grid grid-flow-col gap-px sm:gap-0.5"
      style="grid-template-rows:repeat(7,auto);grid-template-columns:repeat({WEEKS},minmax(0,1fr))"
      on:pointerleave={() => (hovered = "")}
      aria-hidden="true"
    >
      {#each cells as day}
        <span
          class="aspect-square rounded-[2px] {day > today
            ? ''
            : heatClass(activity.days[day]?.length ?? 0)}"
          on:pointerenter={() => (hovered = day <= today ? day : "")}
        ></span>
      {/each}
    </div>
    <div
      class="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-contrast-content/60"
    >
      <span>
        {#if hovered}
          <span class="font-medium text-contrast-content"
            >{people(activity.days[hovered]?.length ?? 0)}</span
          >
          on {formatDate(hovered)}
        {:else}
          Point at or tap a day to see it
        {/if}
      </span>
      <span class="flex items-center gap-2">
        {#each HEAT as step}
          <span class="flex items-center gap-1">
            <span
              class="h-2.5 w-2.5 rounded-[2px] {step.class}"
              aria-hidden="true"
            ></span>{step.label}
          </span>
        {/each}
      </span>
    </div>
  </div>

  <details>
    <summary
      class="inline cursor-pointer text-contrast-content/60 hover:text-contrast-content"
      >Show month by month</summary
    >
    <table class="mt-2 w-full max-w-lg text-left tabular-nums">
      <thead class="text-contrast-content/60">
        <tr>
          <th class="py-1 pr-3 font-medium">Month</th>
          <th class="py-1 pr-3 text-right font-medium">Days used</th>
          <th class="py-1 pr-3 text-right font-medium">Average people</th>
          <th class="py-1 pr-3 text-right font-medium">Peak</th>
          <th class="py-1 text-right font-medium">Different people</th>
        </tr>
      </thead>
      <tbody>
        {#each months as m (m.key)}
          <tr class="border-t border-base-300 text-contrast-content">
            <td class="py-1 pr-3"
              >{monthName(`${m.key}-01`, "long")} {m.key.slice(0, 4)}</td
            >
            <td class="py-1 pr-3 text-right">{m.days}</td>
            <td class="py-1 pr-3 text-right"
              >{m.days ? m.average.toFixed(1) : "—"}</td
            >
            <td class="py-1 pr-3 text-right">{m.peak || "—"}</td>
            <td class="py-1 text-right">{m.people || "—"}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </details>
</div>
