<!-- src/lib/components/admin/AdminSimSection.svelte -->
<!-- Every SIM we supply: the free ones first, then who has the rest. -->
<script lang="ts">
  import Icon from "@iconify/svelte"
  import { toast } from "svelte-sonner"
  import SimFarmModal from "$lib/components/admin/SimFarmModal.svelte"
  import type { ClientSim } from "$lib/api/adminCostsApi"
  import type { AdminBillingStore } from "$lib/utils/adminBillingStore"
  import type { AdminFarmsStore } from "$lib/utils/adminFarmsStore"
  import { formatTelstraNumber } from "$lib/utils/adminCosts"
  import {
    compareSims,
    matchesSim,
    simFarms,
    type SimFarm,
  } from "$lib/utils/adminSims"

  export let store: AdminBillingStore
  export let farms: AdminFarmsStore

  let open = false
  let query = ""
  let moving: ClientSim | null = null

  $: sims = [...($store.sims?.values() ?? [])].flat().sort(compareSims)
  $: freeCount = sims.filter((s) => !s.user_id).length
  $: options = $farms.overview ? simFarms($farms.overview) : []
  $: byId = new Map<string | null, SimFarm>(options.map((f) => [f.id, f]))
  $: shown = sims.filter((s) => matchesSim(s, byId.get(s.user_id), query))
  $: groups = [
    { title: "Free SIMs", sims: shown.filter((s) => !s.user_id) },
    { title: "On farms", sims: shown.filter((s) => s.user_id) },
  ]

  function toggle() {
    open = !open
    if (open) farms.ensure()
  }

  function onSaved(sim: ClientSim, message: string) {
    store.putSim(sim)
    moving = null
    toast.success(message)
  }
</script>

<section class="rounded-xl border border-base-300 bg-base-100">
  <h2>
    <button
      type="button"
      class="flex w-full items-center gap-2 rounded-xl p-3 text-left text-sm transition-colors hover:bg-base-content/5"
      aria-expanded={open}
      on:click={toggle}
    >
      <Icon
        icon={open ? "solar:alt-arrow-down-bold" : "solar:alt-arrow-right-bold"}
        width="12"
        height="12"
        class="flex-shrink-0 text-contrast-content/40"
      />
      <span class="font-semibold text-contrast-content">SIMs</span>
      <span class="text-contrast-content/60">
        {#if $store.sims}
          {sims.length - freeCount} on farms, {freeCount} free
        {:else}
          {$store.costsError ? "Couldn't load" : "Loading…"}
        {/if}
      </span>
    </button>
  </h2>

  {#if open && $store.sims}
    <div class="space-y-4 border-t border-base-300 p-3 text-xs">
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
                  <button
                    type="button"
                    class="btn btn-xs mt-2 self-start border-base-300 bg-base-100 hover:bg-base-200"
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
  {/if}
</section>

{#if moving}
  <SimFarmModal
    sim={moving}
    farm={byId.get(moving.user_id)}
    farms={options}
    onClose={() => (moving = null)}
    {onSaved}
  />
{/if}
