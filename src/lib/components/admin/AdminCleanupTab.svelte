<!-- src/lib/components/admin/AdminCleanupTab.svelte -->
<!-- Cleanup tab of the admin dashboard: farmers with more than one map or
     account, how they connect, and which ones are still used. Only empty maps
     can be deleted. -->
<script lang="ts">
  import { onMount } from "svelte"
  import Icon from "@iconify/svelte"
  import { toast } from "svelte-sonner"
  import AdminFarmLinks from "$lib/components/admin/AdminFarmLinks.svelte"
  import AdminStatBadge from "$lib/components/admin/AdminStatBadge.svelte"
  import DeleteMapModal from "$lib/components/admin/DeleteMapModal.svelte"
  import type { FarmMap } from "$lib/api/adminFarmsApi"
  import {
    farmGroups,
    mapState,
    matchesFarm,
    type FarmGroup,
    type LinkKind,
  } from "$lib/utils/adminFarms"
  import type { AdminFarmsStore } from "$lib/utils/adminFarmsStore"
  import { formatDate } from "$lib/utils/adminFormat"

  export let store: AdminFarmsStore

  type Filter = "maps" | "accounts" | "paddocks" | "all" | "ours"

  let filter: Filter = "maps"
  let searchQuery = ""
  let openId: string | null = null
  let mapToDelete: FarmMap | null = null

  const statCard = "rounded-xl border border-base-300 bg-base-100 p-3"
  const statLabel = "text-xs font-medium text-contrast-content/60"
  const statValue =
    "mt-1.5 text-2xl font-semibold leading-none text-contrast-content"
  const statNote = "mt-1.5 text-xs text-contrast-content/60"
  const th =
    "whitespace-nowrap border-r border-base-300 px-2 py-1.5 font-medium lg:px-3"
  const td = "border-r border-base-300 px-2 py-1.5 lg:px-3"

  const LINK_LABEL: Record<LinkKind, string> = {
    owner: "Same owner",
    phone: "Same phone",
    name: "Same name",
    paddocks: "Same paddocks",
    member: "Joined another farm",
  }

  // Same breakpoint as the other tabs: a table, or stacked rows on phones.
  let w = 1280
  $: isMobile = w < 640

  onMount(() => store.ensure())

  $: groups = $store.overview ? farmGroups($store.overview) : []
  $: mapNames = new Map(
    ($store.overview?.maps ?? []).map((m) => [
      m.id,
      m.name?.trim() || "Unnamed map",
    ]),
  )
  $: clients = groups.filter((g) => !g.staff)
  $: clientMaps = clients.flatMap((g) => (g.maps.length > 1 ? g.maps : []))
  $: emptyCount = clientMaps.filter((m) => mapState(m) === "empty").length
  $: oldCount = clientMaps.filter((m) => mapState(m) === "old").length

  function inFilter(g: FarmGroup, key: Filter): boolean {
    if (key === "ours") return g.staff
    if (g.staff) return false
    if (key === "maps") return g.maps.length > 1
    if (key === "accounts") return g.accounts.length > 1
    return key === "paddocks" ? g.links.includes("paddocks") : true
  }
  $: filters = (
    [
      { key: "maps", label: "Several maps" },
      { key: "accounts", label: "Several accounts" },
      { key: "paddocks", label: "Same paddocks" },
      { key: "all", label: "All" },
      { key: "ours", label: "Our own and test" },
    ] as { key: Filter; label: string }[]
  ).map((f) => ({
    ...f,
    count: groups.filter((g) => inFilter(g, f.key)).length,
  }))
  $: visible = groups.filter(
    (g) => inFilter(g, filter) && matchesFarm(g, searchQuery),
  )

  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`

  /** How many of the farmer's maps are still used, and how many aren't. */
  function mapSummary(g: FarmGroup): string {
    const count = (state: string) =>
      g.maps.filter((m) => mapState(m) === state).length
    return (
      [
        [count("active"), "in use"],
        [count("quiet"), "not used in 2 months"],
        [count("old"), "not used in 6 months"],
        [count("empty"), "empty"],
      ] as [number, string][]
    )
      .filter(([n]) => n)
      .map(([n, label]) => `${n} ${label}`)
      .join(", ")
  }

  function ownerName(map: FarmMap): string {
    const owner = $store.overview?.accounts.find((a) => a.id === map.ownerId)
    return owner?.name?.trim() || owner?.email || "an account with no name"
  }

  function onDeleted(map: FarmMap) {
    mapToDelete = null
    store.removeMap(map.id)
    toast.success(`Deleted ${map.name?.trim() || "the map"}`)
  }

  function toggleRow(g: FarmGroup) {
    openId = openId === g.id ? null : g.id
  }
</script>

<svelte:window bind:innerWidth={w} />

{#if mapToDelete}
  {@const map = mapToDelete}
  <DeleteMapModal
    {map}
    ownerName={ownerName(map)}
    onClose={() => (mapToDelete = null)}
    onDeleted={() => onDeleted(map)}
  />
{/if}

{#if !$store.overview && !$store.loading && $store.error}
  <div class="rounded-xl border border-error/20 bg-error/5 p-8 text-center">
    <p class="font-medium text-error">Couldn't load farms</p>
    <p class="mt-1 text-sm text-contrast-content/60">{$store.error}</p>
    <button class="btn btn-outline btn-sm mt-4" on:click={store.load}
      >Try again</button
    >
  </div>
{:else if !$store.overview}
  <div class="flex items-center justify-center gap-3 py-20" role="status">
    <span class="loading loading-spinner text-contrast-content/50"></span>
    <p class="text-sm text-contrast-content/60">Loading every farm map…</p>
  </div>
{:else}
  <section
    class="grid grid-cols-2 gap-2.5 lg:grid-cols-4"
    aria-label="Cleanup summary"
  >
    <article class={statCard}>
      <p class={statLabel}>Farmers with several maps</p>
      <p class={statValue}>
        {clients.filter((g) => g.maps.length > 1).length}
      </p>
      <p class={statNote}>{clientMaps.length} maps between them</p>
    </article>
    <article class={statCard}>
      <p class={statLabel}>Farmers with several accounts</p>
      <p class={statValue}>
        {clients.filter((g) => g.accounts.length > 1).length}
      </p>
      <p class={statNote}>Matched by phone, name or paddocks</p>
    </article>
    <article class={statCard}>
      <p class={statLabel}>Empty maps</p>
      <p class={statValue}>{emptyCount}</p>
      <p class={statNote}>Of those {clientMaps.length} maps</p>
    </article>
    <article class={statCard}>
      <p class={statLabel}>Not used in 6 months</p>
      <p class={statValue}>{oldCount}</p>
      <p class={statNote}>These still have data on them</p>
    </article>
  </section>

  <section class="rounded-xl border border-base-300 bg-base-100">
    <div
      class="flex flex-col gap-2 px-3 py-2.5 lg:flex-row lg:items-center lg:gap-3"
    >
      <div class="relative flex-1">
        <Icon
          icon="solar:magnifer-bold-duotone"
          width="15"
          height="15"
          class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-contrast-content/35"
        />
        <input
          type="search"
          placeholder="Search name, map, email or phone"
          aria-label="Search farms"
          class="input input-sm w-full border-base-300 bg-base-100 pl-9 text-sm placeholder:text-contrast-content/50"
          bind:value={searchQuery}
        />
      </div>
      <div class="flex flex-wrap gap-1" role="group" aria-label="Filter farms">
        {#each filters as f (f.key)}
          <button
            type="button"
            aria-pressed={filter === f.key}
            class="rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors {filter ===
            f.key
              ? 'bg-base-content text-base-100'
              : 'text-contrast-content/70 hover:bg-base-200'}"
            on:click={() => (filter = f.key)}
          >
            {f.label} <span class="tabular-nums opacity-70">{f.count}</span>
          </button>
        {/each}
      </div>
    </div>
  </section>

  {#if visible.length === 0}
    <div
      class="rounded-xl border border-base-300 bg-base-200/20 p-10 text-center"
    >
      <p class="text-sm text-contrast-content/60">No farmers match.</p>
      <button
        class="btn btn-outline btn-xs mt-3"
        on:click={() => {
          filter = "all"
          searchQuery = ""
        }}>Show all</button
      >
    </div>
  {:else}
    <div class="overflow-hidden rounded-lg border border-base-300 bg-base-100">
      <table class="w-full border-collapse text-left text-xs">
        {#if !isMobile}
          <thead>
            <tr
              class="border-b-2 border-base-300 bg-base-200/60 text-contrast-content/60"
            >
              <th class="w-8 border-r border-base-300"
                ><span class="sr-only">Details</span></th
              >
              <th class={th}>Farmer</th>
              <th class={th}>Linked by</th>
              <th class={th}>Maps</th>
              <th class="w-px whitespace-nowrap px-2 py-1.5 font-medium lg:px-3"
                >Last used</th
              >
            </tr>
          </thead>
        {/if}
        <tbody>
          {#each visible as g (g.id)}
            {@const isOpen = openId === g.id}
            <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
            <tr
              class="cursor-pointer border-b border-base-300 transition-colors hover:bg-base-content/5"
              on:click={() => toggleRow(g)}
            >
              <td
                class="w-8 px-1 text-center {isMobile
                  ? 'py-2 align-top'
                  : 'border-r border-base-300'}"
              >
                <button
                  type="button"
                  class="inline-grid h-6 w-6 place-items-center rounded align-middle"
                  aria-expanded={isOpen}
                  aria-label="Maps and accounts for {g.name}"
                  on:click|stopPropagation={() => toggleRow(g)}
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
              {#if isMobile}
                <td class="space-y-1 py-2 pr-3 text-contrast-content/60">
                  <div class="flex items-center gap-1.5">
                    <span class="text-sm font-medium text-contrast-content"
                      >{g.name}</span
                    >
                    {#if g.paid}
                      <AdminStatBadge value="Paying" tone="success" />
                    {/if}
                  </div>
                  <p>
                    <span class="text-contrast-content"
                      >{plural(g.maps.length, "map")}, {plural(
                        g.accounts.length,
                        "account",
                      )}</span
                    >{#if g.maps.length}: {mapSummary(g)}{/if}
                  </p>
                  <p>
                    Last used {g.lastUsed ? formatDate(g.lastUsed) : "never"}
                  </p>
                  <div class="flex flex-wrap gap-1">
                    {#each g.links as link}
                      <AdminStatBadge value={LINK_LABEL[link]} />
                    {/each}
                  </div>
                </td>
              {:else}
                <td class={td}>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="font-medium text-contrast-content"
                      >{g.name}</span
                    >
                    {#if g.paid}
                      <AdminStatBadge value="Paying" tone="success" />
                    {/if}
                  </div>
                  <div class="text-contrast-content/60">
                    {plural(g.accounts.length, "account")}
                  </div>
                </td>
                <td class={td}>
                  <div class="flex flex-wrap gap-1">
                    {#each g.links as link}
                      <AdminStatBadge value={LINK_LABEL[link]} />
                    {/each}
                  </div>
                </td>
                <td class={td}>
                  <div class="text-contrast-content">
                    {plural(g.maps.length, "map")}
                  </div>
                  <div class="text-contrast-content/60">{mapSummary(g)}</div>
                </td>
                <td
                  class="whitespace-nowrap px-2 py-1.5 text-contrast-content lg:px-3"
                >
                  {g.lastUsed ? formatDate(g.lastUsed) : "Never"}
                </td>
              {/if}
            </tr>
            {#if isOpen}
              <tr>
                <td
                  colspan={isMobile ? 2 : 5}
                  class="border-b border-base-300 bg-base-200/10 p-0"
                >
                  <AdminFarmLinks
                    group={g}
                    {mapNames}
                    onDelete={(map) => (mapToDelete = map)}
                  />
                </td>
              </tr>
            {/if}
          {/each}
        </tbody>
      </table>
    </div>
  {/if}

  <p class="text-xs text-contrast-content/60">
    Two people can share a name, and a farm can share one phone number between
    its tablets, so check before removing anything. Only empty maps with nobody
    on them can be deleted. Use by SKAN staff on a client's map isn't counted.
  </p>
{/if}
