<!-- src/lib/components/admin/AdminFarmLinks.svelte -->
<!-- Expanded row of the admin Cleanup tab: accounts on the left, farm maps on the
     right, and lines for who owns and who is on each one. -->
<script lang="ts">
  import AdminMonthStrip from "$lib/components/admin/AdminMonthStrip.svelte"
  import AdminStatBadge from "$lib/components/admin/AdminStatBadge.svelte"
  import type { FarmAccount, FarmMap } from "$lib/api/adminFarmsApi"
  import {
    MONTH_HEAT,
    canDeleteMap,
    mapContents,
    mapLastUsed,
    mapState,
    type FarmGroup,
    type MapState,
  } from "$lib/utils/adminFarms"
  import { formatDate } from "$lib/utils/adminFormat"

  export let group: FarmGroup
  /** Names of every map, for accounts that are on someone else's. */
  export let mapNames: Map<string, string>
  export let onDelete: (map: FarmMap) => void

  const STATE: Record<
    MapState,
    { label: string; tone: "success" | "info" | "warning" | "error" }
  > = {
    active: { label: "In use", tone: "success" },
    quiet: { label: "Not used in 2 months", tone: "info" },
    old: { label: "Not used in 6 months", tone: "warning" },
    empty: { label: "Empty", tone: "error" },
  }

  // Fixed heights, so the lines can be placed without measuring.
  const GAP = 8
  const ACCOUNT_H = 84
  let w = 1280
  $: isMobile = w < 640
  // Phones have the badge on its own line.
  $: MAP_H = isMobile ? 130 : 108

  $: order = new Map(group.accounts.map((a, i) => [a.id, i]))
  $: maps = [...group.maps].sort(
    (a, b) =>
      (order.get(a.ownerId) ?? 0) - (order.get(b.ownerId) ?? 0) ||
      (mapLastUsed(b) ?? "").localeCompare(mapLastUsed(a) ?? ""),
  )
  $: owners = new Set(maps.map((m) => m.ownerId))
  $: accounts = [
    ...group.accounts.filter((a) => owners.has(a.id)),
    ...group.accounts.filter((a) => !owners.has(a.id)),
  ]
  $: mapY = new Map(maps.map((m, i) => [m.id, i * (MAP_H + GAP) + MAP_H / 2]))
  $: accountY = placeAccounts(accounts, maps, mapY)
  $: height = Math.max(
    maps.length * (MAP_H + GAP) - GAP,
    Math.max(0, ...accountY.values()) + ACCOUNT_H / 2,
  )
  $: lines = connect(accounts, maps)

  /** Each account sits beside its first map, without overlapping. */
  function placeAccounts(
    accounts: FarmAccount[],
    maps: FarmMap[],
    mapY: Map<string, number>,
  ): Map<string, number> {
    const placed = new Map<string, number>()
    let next = ACCOUNT_H / 2
    for (const account of accounts) {
      const first = maps.find((m) => m.ownerId === account.id)
      const y = Math.max(next, first ? (mapY.get(first.id) ?? 0) : 0)
      placed.set(account.id, y)
      next = y + ACCOUNT_H + GAP
    }
    return placed
  }

  function connect(accounts: FarmAccount[], maps: FarmMap[]) {
    return accounts.flatMap((a) =>
      maps
        .map((m) => ({
          key: `${a.id}:${m.id}`,
          from: a.id,
          to: m.id,
          owns: m.ownerId === a.id,
          on: a.currentMapId === m.id,
        }))
        .filter((l) => l.owns || l.on),
    )
  }

  /** Which of this farmer's other maps have the same paddocks. */
  function copiesOf(map: FarmMap): string {
    return group.shared
      .filter((s) => s.a === map.id || s.b === map.id)
      .sort((a, b) => b.count - a.count)
      .map((s) => {
        const other = mapNames.get(s.a === map.id ? s.b : s.a)
        return `${Math.min(s.count, map.paddocks)} of ${map.paddocks} on ${other}`
      })
      .join(", ")
  }

  const mapName = (m: FarmMap) => m.name?.trim() || "Unnamed map"
  function accountNote(a: FarmAccount): string {
    if (a.currentMapId && !mapY.has(a.currentMapId))
      return `On another farm: ${mapNames.get(a.currentMapId) ?? "unknown"}`
    if (!a.currentMapId) return "Not on a map"
    return a.lastUsed
      ? `Last used ${formatDate(a.lastUsed)}`
      : `Never used, joined ${formatDate(a.joined)}`
  }
</script>

<svelte:window bind:innerWidth={w} />

<div class="space-y-3 px-3 py-3 text-xs">
  <div
    class="flex flex-wrap items-center gap-x-4 gap-y-1 text-contrast-content/60"
  >
    <span class="flex items-center gap-1.5">
      <svg width="18" height="4" aria-hidden="true"
        ><path
          d="M0 2H18"
          class="stroke-contrast-content/40"
          stroke-width="2"
        /></svg
      >Owns the map
    </span>
    <span class="flex items-center gap-1.5">
      <svg width="18" height="4" aria-hidden="true"
        ><path d="M0 2H18" class="stroke-primary" stroke-width="3" /></svg
      >Owns it and is on it now
    </span>
    <span class="flex items-center gap-1.5">
      <svg width="18" height="4" aria-hidden="true"
        ><path
          d="M0 2H18"
          class="stroke-primary"
          stroke-width="2"
          stroke-dasharray="4 3"
        /></svg
      >On it now, owned by another account
    </span>
  </div>

  <div class="flex" style="height:{height}px">
    <ul class="relative w-[40%] flex-shrink-0 sm:w-[36%]" aria-label="Accounts">
      {#each accounts as a (a.id)}
        <li
          class="absolute inset-x-0 flex flex-col justify-center overflow-hidden rounded-lg border border-base-300 bg-base-100 px-2 leading-snug text-contrast-content/60"
          style="height:{ACCOUNT_H}px;top:{(accountY.get(a.id) ?? 0) -
            ACCOUNT_H / 2}px"
        >
          <div class="flex items-center gap-1.5">
            <span class="truncate font-medium text-contrast-content"
              >{a.name?.trim() || "No name"}</span
            >
            {#if a.paid && !isMobile}
              <AdminStatBadge value="Paying" tone="success" />
            {/if}
          </div>
          {#if a.paid && isMobile}
            <div><AdminStatBadge value="Paying" tone="success" /></div>
          {:else}
            <div class="truncate" title={a.email ?? ""}>
              {a.email ?? "No email"}
            </div>
          {/if}
          <div class="truncate">
            {#if a.phone}
              <a
                class="tabular-nums text-contrast-content underline underline-offset-2"
                href="tel:{a.phone.replace(/\s/g, '')}">{a.phone}</a
              >
            {:else}No phone number{/if}
          </div>
          <div class="truncate" title={accountNote(a)}>{accountNote(a)}</div>
        </li>
      {/each}
    </ul>

    <svg
      class="w-8 flex-shrink-0 sm:w-16"
      {height}
      viewBox="0 0 64 {height}"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
    >
      {#each lines as l (l.key)}
        {@const y1 = accountY.get(l.from) ?? 0}
        {@const y2 = mapY.get(l.to) ?? 0}
        <path
          d="M0 {y1}C32 {y1} 32 {y2} 64 {y2}"
          class={l.on ? "stroke-primary" : "stroke-contrast-content/40"}
          stroke-width={l.on && l.owns ? 3 : 2}
          stroke-dasharray={l.owns ? undefined : "4 3"}
          vector-effect="non-scaling-stroke"
        />
      {/each}
    </svg>

    <ul class="min-w-0 flex-1 space-y-2" aria-label="Farm maps">
      {#each maps as m (m.id)}
        {@const state = STATE[mapState(m)]}
        {@const last = mapLastUsed(m)}
        {@const copies = copiesOf(m)}
        <li
          class="flex flex-col justify-center gap-0.5 overflow-hidden rounded-lg border border-base-300 bg-base-100 px-2 leading-snug text-contrast-content/60"
          style="height:{MAP_H}px"
        >
          <div class="flex items-center gap-1.5">
            <span class="truncate font-medium text-contrast-content"
              >{mapName(m)}</span
            >
            {#if !isMobile}
              <AdminStatBadge value={state.label} tone={state.tone} />
            {/if}
            {#if canDeleteMap(m)}
              <button
                type="button"
                class="ml-auto flex-shrink-0 rounded px-1.5 py-0.5 font-medium text-error transition-colors hover:bg-error/10"
                aria-label="Delete {mapName(m)}"
                on:click={() => onDelete(m)}>Delete</button
              >
            {/if}
          </div>
          {#if isMobile}
            <div><AdminStatBadge value={state.label} tone={state.tone} /></div>
          {/if}
          <div class="truncate">
            {last
              ? `Last used ${formatDate(last)}`
              : "Never used"}{#if m.members && !isMobile},
              {m.members === 1 ? "1 person" : `${m.members} people`} on it now{/if}
          </div>
          <div class="truncate" title={mapContents(m)}>
            {mapContents(m)}{#if m.members && isMobile}, {m.members} on it now{/if}
          </div>
          <div class="truncate" title={copies}>
            {#if copies}
              Same paddocks: {copies}
            {:else}
              Made {formatDate(m.createdAt)}
            {/if}
          </div>
          <AdminMonthStrip days={m.days} height="h-2.5" />
        </li>
      {/each}
      {#if !maps.length}
        <li class="pt-2 text-contrast-content/60">No farm maps</li>
      {/if}
    </ul>
  </div>

  {#if maps.length}
    <div
      class="flex flex-wrap items-center gap-x-3 gap-y-1 text-contrast-content/60"
    >
      <span>Days used each month since May 2024:</span>
      {#each MONTH_HEAT as step}
        <span class="flex items-center gap-1">
          <span
            class="h-2.5 w-2.5 rounded-[2px] {step.class}"
            aria-hidden="true"
          ></span>{step.label}
        </span>
      {/each}
    </div>
  {/if}
</div>
