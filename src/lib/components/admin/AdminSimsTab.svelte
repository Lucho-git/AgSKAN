<!-- src/lib/components/admin/AdminSimsTab.svelte -->
<!-- SIMs tab: every SIM we supply, the free ones first, then who has the rest. -->
<script lang="ts">
  import { onMount } from "svelte"
  import { toast } from "svelte-sonner"
  import SimFarmModal from "$lib/components/admin/SimFarmModal.svelte"
  import type { ClientSim } from "$lib/api/adminCostsApi"
  import type { AdminBillingStore } from "$lib/utils/adminBillingStore"
  import type { AdminFarmsStore } from "$lib/utils/adminFarmsStore"
  import { formatMoney } from "$lib/utils/adminBilling"
  import {
    formatTelstraNumber,
    simPlanCounts,
    simRenewal,
    simsCost,
    simsToRenew,
    tabletCount,
  } from "$lib/utils/adminCosts"
  import { formatDate } from "$lib/utils/adminFormat"
  import {
    compareSims,
    matchesSim,
    simFarms,
    type SimFarm,
  } from "$lib/utils/adminSims"

  export let store: AdminBillingStore
  export let farms: AdminFarmsStore

  let query = ""
  let moving: ClientSim | null = null

  $: sims = [...($store.sims?.values() ?? [])].flat().sort(compareSims)
  $: freeCount = sims.filter((s) => !s.user_id).length
  $: plans = simPlanCounts(sims)
  $: renewCount = simsToRenew(sims).length
  $: options = $farms.overview ? simFarms($farms.overview) : []
  $: byId = new Map<string | null, SimFarm>(options.map((f) => [f.id, f]))
  $: shown = sims.filter((s) => matchesSim(s, byId.get(s.user_id), query))
  $: groups = [
    { title: "Free SIMs", sims: shown.filter((s) => !s.user_id) },
    { title: "On farms", sims: shown.filter((s) => s.user_id) },
  ]

  function planText(sim: ClientSim): string {
    if (!sim.plan) return "No plan set"
    if (sim.plan === "monthly") return "Monthly"
    if (!sim.renews_on) return "Prepaid, no renewal date"
    const overdue = simRenewal(sim) === "overdue"
    return `Prepaid, ${overdue ? "was due" : "renews"} ${formatDate(sim.renews_on)}`
  }

  function onSaved(sim: ClientSim, message: string) {
    store.putSim(sim)
    moving = null
    toast.success(message)
  }

  const statCard = "rounded-xl border border-base-300 bg-base-100 p-3"
  const statLabel = "text-xs font-medium text-contrast-content/60"
  const statValue =
    "mt-1.5 text-xl font-semibold leading-none tabular-nums text-contrast-content sm:text-2xl sm:leading-none"

  onMount(() => {
    store.ensure()
    farms.ensure()
  })
</script>

{#if !$store.sims}
  {#if $store.costsError}
    <div class="rounded-xl border border-error/20 bg-error/5 p-8 text-center">
      <p class="font-medium text-error">{$store.costsError}</p>
      <button class="btn btn-outline btn-sm mt-4" on:click={store.load}
        >Try again</button
      >
    </div>
  {:else}
    <div class="flex items-center justify-center gap-3 py-20" role="status">
      <span class="loading loading-spinner text-contrast-content/50"></span>
      <p class="text-sm text-contrast-content/60">Loading SIMs…</p>
    </div>
  {/if}
{:else}
  <section
    class="grid grid-cols-2 gap-2.5 lg:grid-cols-4"
    aria-label="SIM summary"
  >
    <article class={statCard}>
      <p class={statLabel}>SIMs on farms</p>
      <p class={statValue}>{sims.length - freeCount}</p>
    </article>
    <article class={statCard}>
      <p class={statLabel}>Free SIMs</p>
      <p class={statValue}>{freeCount}</p>
    </article>
    <article class={statCard}>
      <p class={statLabel}>Tablets</p>
      <p class={statValue}>{tabletCount(sims)}</p>
    </article>
    <article class={statCard}>
      <p class={statLabel}>What they cost</p>
      <p class={statValue}>{formatMoney(simsCost(sims))}</p>
      <p class="mt-1.5 text-xs text-contrast-content/60">
        a year: {plans.prepaid} prepaid at $200 a year, {plans.monthly} at $20 a
        month
      </p>
      {#if renewCount}
        <p class="mt-1 text-xs text-warning">{renewCount} due for renewal</p>
      {/if}
    </article>
  </section>

  <section class="rounded-xl border border-base-300 bg-base-100">
    <div class="space-y-4 p-3 text-xs">
      <input
        type="search"
        class="input input-sm w-full border-base-300 bg-base-100 text-sm placeholder:text-contrast-content/50 sm:max-w-xs"
        placeholder="Search number, tablet or farm"
        aria-label="Search SIMs"
        bind:value={query}
      />

      {#if $farms.error}
        <p class="text-error">
          Couldn't load the farms.
          <button type="button" class="underline" on:click={farms.load}
            >Try again</button
          >
        </p>
      {/if}

      {#each groups as group (group.title)}
        <div>
          <h3 class="font-semibold text-contrast-content">
            {group.title}
            <span class="font-normal tabular-nums text-contrast-content/60"
              >{group.sims.length}</span
            >
          </h3>
          {#if group.sims.length}
            <ul
              class="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
            >
              {#each group.sims as sim (sim.id)}
                {@const farm = byId.get(sim.user_id)}
                {@const number = formatTelstraNumber(sim.telstra_number)}
                <li
                  class="flex min-w-0 flex-col rounded-lg border border-base-300 p-2.5"
                >
                  <p
                    class="text-sm font-semibold tabular-nums text-contrast-content"
                  >
                    {number}
                  </p>
                  {#if sim.sim_number}
                    <p class="tabular-nums text-contrast-content/60">
                      SIM {sim.sim_number}
                    </p>
                  {/if}
                  <p
                    class="mt-1 truncate {sim.tablet_id
                      ? 'text-contrast-content'
                      : 'text-contrast-content/60'}"
                  >
                    {sim.tablet_id ? `Tablet ${sim.tablet_id}` : "No tablet"}
                  </p>
                  {#if sim.user_id}
                    <p
                      class="truncate text-contrast-content"
                      title={farm ? `${farm.farm}, ${farm.owner}` : undefined}
                    >
                      {farm?.farm ??
                        ($farms.overview
                          ? "Unknown farm"
                          : $farms.error
                            ? ""
                            : "Loading…")}
                    </p>
                  {/if}
                  <p
                    class="mb-2 mt-1 {simRenewal(sim) === 'ok' && sim.plan
                      ? 'text-contrast-content/60'
                      : 'text-warning'}"
                  >
                    {planText(sim)}
                  </p>
                  <button
                    type="button"
                    class="btn btn-xs mt-auto self-start border-base-300 bg-base-100 hover:bg-base-200"
                    aria-label="{sim.user_id ? 'Detach' : 'Assign'} {number}"
                    disabled={!$farms.overview}
                    on:click={() => (moving = sim)}
                    >{sim.user_id ? "Detach" : "Assign"}</button
                  >
                </li>
              {/each}
            </ul>
          {:else}
            <p class="mt-1 text-contrast-content/60">
              {query.trim()
                ? "None match."
                : group.title === "Free SIMs"
                  ? "None. Detach a SIM from its farm and it shows here."
                  : "None."}
            </p>
          {/if}
        </div>
      {/each}
    </div>
  </section>
{/if}

{#if moving}
  <SimFarmModal
    sim={moving}
    farm={byId.get(moving.user_id)}
    farms={options}
    onClose={() => (moving = null)}
    {onSaved}
  />
{/if}
