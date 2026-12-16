<!-- src/lib/components/admin/AdminActivityTab.svelte -->
<!-- Activity tab of the admin dashboard: how much paying clients use AgSKAN over
     the year, and who to call before they renew. -->
<script lang="ts">
  import { onMount } from "svelte"
  import Icon from "@iconify/svelte"
  import AdminActivityDetail from "$lib/components/admin/AdminActivityDetail.svelte"
  import AdminColumnChart from "$lib/components/admin/AdminColumnChart.svelte"
  import AdminStatBadge from "$lib/components/admin/AdminStatBadge.svelte"
  import AdminWinBackList from "$lib/components/admin/AdminWinBackList.svelte"
  import type { BillingClient } from "$lib/api/adminBillingApi"
  import {
    GPS_LOG_START,
    WEEKS,
    compareRisk,
    firstWeek,
    heatClass,
    latestSeason,
    renewalDate,
    riskReason,
    toDay,
    toMs,
    weeklyTotals,
    type ActivityRisk,
    type ClientActivity,
    type SeasonUse,
  } from "$lib/utils/adminActivity"
  import { formatMoney, matchesSearch } from "$lib/utils/adminBilling"
  import type { AdminBillingStore } from "$lib/utils/adminBillingStore"
  import {
    MAPPED_A_LOT_HA,
    USED_A_LOT_DAYS,
    farmers,
    mappedHardlyUsed,
    matchesFarm,
    stoppedUsing,
  } from "$lib/utils/adminFarms"
  import type { AdminFarmsStore } from "$lib/utils/adminFarmsStore"
  import { formatDate } from "$lib/utils/adminFormat"

  export let store: AdminBillingStore
  export let farms: AdminFarmsStore

  type Row = { client: BillingClient; activity: ClientActivity }
  type Filter = "call" | "all" | "no_seeding" | "no_harvest"
  type WinBack = "stopped" | "mapped"

  let filter: Filter = "call"
  /** Set while a list of all farms, free ones included, is showing. */
  let winBack: WinBack | null = null
  let searchQuery = ""
  let openId: string | null = null

  const WEEK_MS = 7 * 24 * 60 * 60 * 1000
  const now = Date.now()
  const start = firstWeek(now)
  const seeding = latestSeason("seeding", now)
  const harvest = latestSeason("harvest", now)

  const statCard = "rounded-xl border border-base-300 bg-base-100 p-3"
  const statLabel = "text-xs font-medium text-contrast-content/60"
  const statValue =
    "mt-1.5 text-2xl font-semibold leading-none text-contrast-content"
  const statNote = "mt-1.5 text-xs text-contrast-content/60"
  const th =
    "whitespace-nowrap border-r border-base-300 px-2 py-1.5 font-medium lg:px-3"
  const td = "border-r border-base-300 px-2 py-1.5 lg:px-3"

  const RISK_TONE: Record<
    ActivityRisk,
    "error" | "warning" | "info" | "muted"
  > = { inactive: "error", low: "warning", new: "info", ok: "muted" }

  // Same breakpoint as the other tabs: a table, or stacked rows on phones.
  let w = 1280
  $: isMobile = w < 640

  onMount(() => {
    store.ensure()
    farms.ensure()
  })

  $: subscribed = $store.clients.filter((c) => c.subscription)
  $: rows = subscribed
    .flatMap((client): Row[] => {
      const activity = client.userId && $store.activity?.get(client.userId)
      return activity ? [{ client, activity }] : []
    })
    .sort(compareRisk)
  $: unknownCount = subscribed.length - rows.length

  function inFilter({ activity }: Row, key: Filter): boolean {
    if (key === "call")
      return activity.risk === "inactive" || activity.risk === "low"
    if (key === "all") return true
    const season = key === "no_seeding" ? activity.seeding : activity.harvest
    return season.days === 0 && !season.beforeJoined
  }

  $: filters = (
    [
      { key: "call", label: "Worth a call" },
      { key: "no_seeding", label: "No seeding use" },
      { key: "no_harvest", label: "No harvest use" },
      { key: "all", label: "All" },
    ] as { key: Filter; label: string }[]
  ).map((f) => ({ ...f, count: rows.filter((r) => inFilter(r, f.key)).length }))
  $: visible = rows.filter(
    (r) => inFilter(r, filter) && matchesSearch(r.client, searchQuery),
  )

  $: allFarmers = $farms.overview ? farmers($farms.overview) : []
  $: winBacks = {
    stopped: stoppedUsing(allFarmers, now),
    mapped: mappedHardlyUsed(allFarmers, now),
  }
  $: winBackFilters = [
    {
      key: "stopped",
      label: "Stopped using it",
      count: winBacks.stopped.length,
    },
    {
      key: "mapped",
      label: "Mapped but hardly used",
      count: winBacks.mapped.length,
    },
  ] as { key: WinBack; label: string; count: number }[]
  $: winBackRows = winBack
    ? winBacks[winBack].filter((f) => matchesFarm(f, searchQuery))
    : []

  const chip = (active: boolean) =>
    `rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
      active
        ? "bg-base-content text-base-100"
        : "text-contrast-content/70 hover:bg-base-200"
    }`

  function renewals(list: Row[]): string {
    const total = list.reduce(
      (sum, r) => sum + (r.client.subscription?.nextInvoice?.amount ?? 0),
      0,
    )
    return formatMoney(total)
  }
  $: inactive = rows.filter((r) => r.activity.risk === "inactive")
  $: low = rows.filter((r) => r.activity.risk === "low")
  // Clients who joined after a season can't have used it then.
  $: seedingClients = rows.filter((r) => !r.activity.seeding.beforeJoined)
  $: harvestClients = rows.filter((r) => !r.activity.harvest.beforeJoined)

  // Label the week each month starts in.
  function monthLabel(weekStart: string): string {
    const end = new Date(toMs(weekStart) + WEEK_MS - 1)
    if (end.getUTCDate() > 7) return ""
    return end.toLocaleDateString("en-AU", { month: "short", timeZone: "UTC" })
  }
  $: columns = weeklyTotals(
    rows.map((r) => r.activity),
    now,
  ).map((week) => ({
    label: monthLabel(week.start),
    title: `Week of ${formatDate(week.start)}`,
    values: [week.people],
    note: `${week.clients} client${week.clients === 1 ? "" : "s"}${
      week.start < GPS_LOG_START ? ", trails and markers only" : ""
    }`,
  }))

  const weekOf = (day: string) => Math.floor((toMs(day) - start) / WEEK_MS)
  const bands = [seeding, harvest].map((s) => ({
    label: s.label,
    from: Math.max(0, weekOf(s.from)),
    to: Math.min(WEEKS - 1, weekOf(s.to)),
  }))

  function seasonText(s: SeasonUse): string {
    if (s.beforeJoined) return "not joined"
    return s.days ? `${s.days} day${s.days === 1 ? "" : "s"}` : "none"
  }

  function renewalText(client: BillingClient): string {
    const date = renewalDate(client)
    if (!date) return "No renewal date"
    return client.subscription?.nextInvoice
      ? formatDate(date)
      : `Ends ${formatDate(date)}`
  }

  function toggleRow(client: BillingClient) {
    openId = openId === client.customerId ? null : client.customerId
  }
</script>

<svelte:window bind:innerWidth={w} />

{#if !$store.activity && !$store.loading && ($store.activityError || $store.error)}
  <div class="rounded-xl border border-error/20 bg-error/5 p-8 text-center">
    <p class="font-medium text-error">Couldn't load activity</p>
    <p class="mt-1 text-sm text-contrast-content/60">
      {$store.activityError || $store.error}
    </p>
    <button class="btn btn-outline btn-sm mt-4" on:click={store.load}
      >Try again</button
    >
  </div>
{:else if !$store.activity}
  <div class="flex items-center justify-center gap-3 py-20" role="status">
    <span class="loading loading-spinner text-contrast-content/50"></span>
    <p class="text-sm text-contrast-content/60">Loading a year of activity…</p>
  </div>
{:else}
  <section
    class="grid grid-cols-2 gap-2.5 lg:grid-cols-4"
    aria-label="Activity summary"
  >
    <article class={statCard}>
      <p class={statLabel}>Not used in 6 months</p>
      <p class="{statValue} {inactive.length ? 'text-error' : ''}">
        {inactive.length}
      </p>
      <p class={statNote}>{renewals(inactive)} of renewals</p>
    </article>
    <article class={statCard}>
      <p class={statLabel}>Hardly using it</p>
      <p class="{statValue} {low.length ? 'text-warning' : ''}">{low.length}</p>
      <p class={statNote}>{renewals(low)} of renewals</p>
    </article>
    <article class={statCard}>
      <p class={statLabel}>Used in {seeding.label.toLowerCase()}</p>
      <p class={statValue}>
        {seedingClients.filter((r) => r.activity.seeding.days).length}
      </p>
      <p class={statNote}>of {seedingClients.length} clients at the time</p>
    </article>
    <article class={statCard}>
      <p class={statLabel}>Used in {harvest.label.toLowerCase()}</p>
      <p class={statValue}>
        {harvestClients.filter((r) => r.activity.harvest.days).length}
      </p>
      <p class={statNote}>of {harvestClients.length} clients at the time</p>
    </article>
  </section>

  <section class="{statCard} space-y-3">
    <h2 class="text-sm font-semibold text-contrast-content">
      People at paying clients using AgSKAN each week
    </h2>
    <AdminColumnChart
      label="People using AgSKAN each week"
      series={[{ name: "people", class: "bg-primary" }]}
      columnHeading="Week"
      {columns}
      {bands}
    />
    {#if toDay(start) < GPS_LOG_START}
      <p class="text-xs text-contrast-content/60">
        GPS use has only been logged since {formatDate(GPS_LOG_START)}. Before
        that only trails and markers count, so earlier months look quieter than
        they were.
      </p>
    {/if}
  </section>

  <section class="rounded-xl border border-base-300 bg-base-100">
    <div class="space-y-2.5 px-3 py-2.5">
      <div class="relative">
        <Icon
          icon="solar:magnifer-bold-duotone"
          width="15"
          height="15"
          class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-contrast-content/35"
        />
        <input
          type="search"
          placeholder="Search name, farm or email"
          aria-label="Search activity"
          class="input input-sm w-full border-base-300 bg-base-100 pl-9 text-sm placeholder:text-contrast-content/50"
          bind:value={searchQuery}
        />
      </div>
      <div class="flex flex-wrap gap-x-6 gap-y-2">
        <div role="group" aria-label="Filter activity">
          <p class={statLabel}>Paying clients</p>
          <div class="mt-1 flex flex-wrap gap-1">
            {#each filters as f (f.key)}
              {@const active = !winBack && filter === f.key}
              <button
                type="button"
                aria-pressed={active}
                class={chip(active)}
                on:click={() => {
                  filter = f.key
                  winBack = null
                }}
              >
                {f.label} <span class="tabular-nums opacity-70">{f.count}</span>
              </button>
            {/each}
          </div>
        </div>
        <div role="group" aria-label="Farms to win back">
          <p class={statLabel}>All farms, free ones included</p>
          <div class="mt-1 flex flex-wrap gap-1">
            {#each winBackFilters as f (f.key)}
              <button
                type="button"
                aria-pressed={winBack === f.key}
                class={chip(winBack === f.key)}
                on:click={() => (winBack = f.key)}
              >
                {f.label}
                {#if $farms.overview}
                  <span class="tabular-nums opacity-70">{f.count}</span>
                {/if}
              </button>
            {/each}
          </div>
        </div>
      </div>
    </div>
  </section>

  {#if winBack}
    <p class="text-xs text-contrast-content/60">
      {#if winBack === "stopped"}
        Used it on {USED_A_LOT_DAYS} or more days, but not in the past 2 months.
        Most used first.
      {:else}
        {MAPPED_A_LOT_HA} ha or more mapped, but used on fewer than {USED_A_LOT_DAYS}
        days and not in the past month. Biggest first. Days they only had the map
        open before {formatDate(GPS_LOG_START)} weren't logged.
      {/if}
    </p>
    {#if $farms.error}
      <div class="rounded-xl border border-error/20 bg-error/5 p-8 text-center">
        <p class="font-medium text-error">Couldn't load farms</p>
        <p class="mt-1 text-sm text-contrast-content/60">{$farms.error}</p>
        <button
          class="btn btn-outline btn-sm mt-4"
          disabled={$farms.loading}
          on:click={farms.load}>Try again</button
        >
      </div>
    {:else if !$farms.overview}
      <div class="flex items-center justify-center gap-3 py-20" role="status">
        <span class="loading loading-spinner text-contrast-content/50"></span>
        <p class="text-sm text-contrast-content/60">Loading every farm map…</p>
      </div>
    {:else if winBackRows.length}
      <AdminWinBackList farmers={winBackRows} {isMobile} />
    {:else}
      <p
        class="rounded-xl border border-base-300 bg-base-200/20 p-10 text-center text-sm text-contrast-content/60"
      >
        No farms match.
      </p>
    {/if}
  {:else if visible.length === 0}
    <div
      class="rounded-xl border border-base-300 bg-base-200/20 p-10 text-center"
    >
      <p class="text-sm text-contrast-content/60">No clients match.</p>
      <button
        class="btn btn-outline btn-xs mt-3"
        on:click={() => {
          filter = "all"
          searchQuery = ""
        }}>Show all</button
      >
    </div>
  {:else if isMobile}
    <div
      class="divide-y divide-base-300 overflow-hidden rounded-lg border border-base-300 bg-base-100 text-xs"
    >
      {#each visible as { client, activity } (client.customerId)}
        {@const isOpen = openId === client.customerId}
        {@const reason = riskReason(activity)}
        <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
        <div
          class="cursor-pointer py-2 pl-1 pr-3 transition-colors hover:bg-base-content/5"
          on:click={() => toggleRow(client)}
        >
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="grid h-6 w-6 flex-shrink-0 place-items-center rounded"
              aria-expanded={isOpen}
              aria-label="Activity details for {client.name}"
              on:click|stopPropagation={() => toggleRow(client)}
            >
              <Icon
                icon={isOpen
                  ? "solar:alt-arrow-down-bold"
                  : "solar:alt-arrow-right-bold"}
                width="12"
                height="12"
                class="text-contrast-content/40"
              />
            </button>
            <span
              class="min-w-0 flex-1 truncate text-sm font-medium text-contrast-content"
              >{client.name}</span
            >
            {#if reason}
              <AdminStatBadge value={reason} tone={RISK_TONE[activity.risk]} />
            {/if}
          </div>
          <div class="space-y-1 pl-8 text-contrast-content/60">
            <div class="flex h-3 gap-px" aria-hidden="true">
              {#each activity.weeks as people}
                <span class="flex-1 rounded-[1px] {heatClass(people)}"></span>
              {/each}
            </div>
            <p>
              Last used {formatDate(activity.lastUsed)} · Seeding {seasonText(
                activity.seeding,
              )} · Harvest {seasonText(activity.harvest)}
            </p>
            <p>
              Renewal <span class="text-contrast-content"
                >{renewalText(client)}</span
              >
              {#if client.phone}
                · <a
                  class="text-contrast-content underline underline-offset-2"
                  href="tel:{client.phone.replace(/\s/g, '')}"
                  on:click|stopPropagation>Call {client.phone}</a
                >
              {/if}
            </p>
          </div>
        </div>
        {#if isOpen}
          <div class="bg-base-200/10">
            <AdminActivityDetail {client} {activity} />
          </div>
        {/if}
      {/each}
    </div>
  {:else}
    <div
      class="overflow-hidden overflow-x-auto rounded-lg border border-base-300 bg-base-100"
    >
      <table class="w-full border-collapse text-left text-xs">
        <thead>
          <tr
            class="border-b-2 border-base-300 bg-base-200/60 text-contrast-content/60"
          >
            <th class="w-8 border-r border-base-300"
              ><span class="sr-only">Details</span></th
            >
            <th class={th}>Client</th>
            <th class="{th} w-px">Last used</th>
            <th class="{th} w-[30%]">Past year, by week</th>
            <th class="{th} w-px">Seasons</th>
            <th class="w-px whitespace-nowrap px-2 py-1.5 font-medium lg:px-3"
              >Renewal</th
            >
          </tr>
        </thead>
        <tbody>
          {#each visible as { client, activity } (client.customerId)}
            {@const isOpen = openId === client.customerId}
            {@const reason = riskReason(activity)}
            <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
            <tr
              class="cursor-pointer border-b border-base-300 transition-colors hover:bg-base-content/5"
              on:click={() => toggleRow(client)}
            >
              <td class="w-8 border-r border-base-300 px-1 text-center">
                <button
                  type="button"
                  class="inline-grid h-6 w-6 place-items-center rounded align-middle"
                  aria-expanded={isOpen}
                  aria-label="Activity details for {client.name}"
                  on:click|stopPropagation={() => toggleRow(client)}
                >
                  <Icon
                    icon={isOpen
                      ? "solar:alt-arrow-down-bold"
                      : "solar:alt-arrow-right-bold"}
                    width="12"
                    height="12"
                    class="text-contrast-content/40"
                  />
                </button>
              </td>
              <td class={td}>
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="font-medium text-contrast-content"
                    >{client.name}</span
                  >
                  {#if reason}
                    <AdminStatBadge
                      value={reason}
                      tone={RISK_TONE[activity.risk]}
                    />
                  {/if}
                </div>
                <div class="text-contrast-content/60">
                  {#if client.phone}
                    <a
                      class="whitespace-nowrap tabular-nums text-contrast-content underline underline-offset-2 hover:no-underline"
                      href="tel:{client.phone.replace(/\s/g, '')}"
                      aria-label="Call {client.name} on {client.phone}"
                      on:click|stopPropagation>{client.phone}</a
                    >
                  {:else}
                    No phone number
                  {/if}
                </div>
              </td>
              <td class="{td} whitespace-nowrap text-contrast-content">
                {activity.lastUsed ? formatDate(activity.lastUsed) : "Never"}
              </td>
              <td class={td}>
                <div class="flex h-4 gap-px" aria-hidden="true">
                  {#each activity.weeks as people}
                    <span class="flex-1 rounded-[1px] {heatClass(people)}"
                    ></span>
                  {/each}
                </div>
                <div class="mt-0.5 text-contrast-content/60">
                  {activity.daysUsed}
                  {activity.daysUsed === 1 ? "day" : "days"}, peak {activity.peak}
                  {activity.peak === 1 ? "person" : "people"}
                </div>
              </td>
              <td class="{td} whitespace-nowrap text-contrast-content/60">
                <div>
                  Seeding <span class="text-contrast-content"
                    >{seasonText(activity.seeding)}</span
                  >
                </div>
                <div>
                  Harvest <span class="text-contrast-content"
                    >{seasonText(activity.harvest)}</span
                  >
                </div>
              </td>
              <td class="whitespace-nowrap px-2 py-1.5 lg:px-3">
                <div class="text-contrast-content">{renewalText(client)}</div>
                {#if client.subscription?.nextInvoice}
                  <div class="tabular-nums text-contrast-content/60">
                    {formatMoney(
                      client.subscription.nextInvoice.amount,
                      client.subscription.nextInvoice.currency,
                    )}
                  </div>
                {/if}
              </td>
            </tr>
            {#if isOpen}
              <tr>
                <td
                  colspan="6"
                  class="border-b border-base-300 bg-base-200/10 p-0"
                >
                  <AdminActivityDetail {client} {activity} />
                </td>
              </tr>
            {/if}
          {/each}
        </tbody>
      </table>
    </div>
  {/if}

  <p class="text-xs text-contrast-content/60">
    Seeding is April to June and harvest is October to December. Visits by SKAN
    staff to a client's map aren't counted.
    {#if unknownCount}
      {unknownCount} paying {unknownCount === 1
        ? "client isn't"
        : "clients aren't"} linked to an AgSKAN account, so their use can't be shown.
    {/if}
  </p>
{/if}
