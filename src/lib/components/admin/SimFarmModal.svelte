<!-- src/lib/components/admin/SimFarmModal.svelte -->
<!-- Takes a SIM off its farm, or gives a free one to a farm. -->
<script lang="ts">
  import { onMount } from "svelte"
  import Icon from "@iconify/svelte"
  import { X } from "lucide-svelte"
  import { adminCostsApi, type ClientSim } from "$lib/api/adminCostsApi"
  import { formatTelstraNumber } from "$lib/utils/adminCosts"
  import { matchesWords, type SimFarm } from "$lib/utils/adminSims"

  export let sim: ClientSim
  /** The farm it's on now. Not known for an account without a map. */
  export let farm: SimFarm | undefined
  export let farms: SimFarm[]
  export let onClose: () => void
  export let onSaved: (sim: ClientSim, message: string) => void

  const MAX_RESULTS = 6
  const detaching = !!sim.user_id
  const number = formatTelstraNumber(sim.telstra_number)
  const field =
    "input input-sm w-full border-base-300 bg-base-100 text-sm placeholder:text-contrast-content/50"

  let keepTablet = true
  let query = ""
  let chosen: SimFarm | null = null
  let tablet = sim.tablet_id ?? ""
  let saving = false
  let error = ""
  let dialog: HTMLFormElement

  $: matches = query.trim()
    ? farms.filter((f) => matchesWords(f.search, query.trim()))
    : []

  function close() {
    if (!saving) onClose()
  }

  async function save() {
    if (saving || (!detaching && !chosen)) return
    saving = true
    error = ""
    try {
      const saved = await adminCostsApi.moveSim(sim.id, {
        user_id: detaching ? null : (chosen?.id ?? null),
        tablet_id: detaching
          ? keepTablet
            ? sim.tablet_id
            : null
          : tablet.trim() || null,
        // These belong to the farm it was on.
        tablet_login: null,
        vehicle: null,
      })
      onSaved(
        saved,
        detaching ? `${number} is free` : `${number} is with ${chosen?.farm}`,
      )
    } catch (err: any) {
      error = err?.message || "Could not save the SIM"
    } finally {
      saving = false
    }
  }

  onMount(() => {
    const opener = document.activeElement as HTMLElement | null
    dialog.querySelector<HTMLElement>("[data-first]")?.focus()
    return () => opener?.focus?.()
  })
</script>

<svelte:window on:keydown={(e) => e.key === "Escape" && close()} />

<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
<div
  class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 pb-20 font-inter backdrop-blur-sm lg:pb-4"
  on:click|self={close}
>
  <form
    class="flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-base-100 shadow-2xl"
    role="dialog"
    aria-modal="true"
    aria-labelledby="sim-farm-title"
    bind:this={dialog}
    on:submit|preventDefault={save}
  >
    <div class="flex items-center justify-between gap-3 px-5 py-4">
      <div class="flex min-w-0 items-center gap-3">
        <div
          class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-base-content/10"
        >
          <Icon
            icon="solar:sim-card-bold-duotone"
            width="18"
            height="18"
            class="text-base-content"
          />
        </div>
        <div class="min-w-0">
          <h4
            id="sim-farm-title"
            class="text-base font-semibold text-contrast-content"
          >
            {detaching ? "Detach SIM" : "Assign SIM"}
          </h4>
          <p class="truncate text-xs tabular-nums text-contrast-content/60">
            {number}{sim.tablet_id ? `, tablet ${sim.tablet_id}` : ""}
          </p>
        </div>
      </div>
      <button
        type="button"
        class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full transition-colors hover:bg-base-200"
        on:click={close}
        disabled={saving}
        aria-label="Close"
      >
        <X class="h-4 w-4 text-contrast-content/60" />
      </button>
    </div>

    <div
      class="min-h-0 space-y-4 overflow-y-auto border-y border-base-300 px-5 py-4 text-sm text-contrast-content"
    >
      {#if detaching}
        <p>
          This takes it off <span class="font-semibold"
            >{farm?.farm ?? "its farm"}</span
          > and puts it in your free SIMs.
        </p>
        {#if sim.tablet_id}
          <fieldset class="space-y-2">
            <legend class="sr-only">Tablet {sim.tablet_id}</legend>
            <label class="flex cursor-pointer items-center gap-2.5">
              <input
                type="radio"
                class="radio radio-sm"
                bind:group={keepTablet}
                value={true}
              />
              Keep tablet {sim.tablet_id} with this SIM
            </label>
            <label class="flex cursor-pointer items-center gap-2.5">
              <input
                type="radio"
                class="radio radio-sm"
                bind:group={keepTablet}
                value={false}
              />
              Detach the tablet too
            </label>
          </fieldset>
        {/if}
        {#if sim.vehicle || sim.tablet_login}
          <p class="text-xs text-contrast-content/60">
            Clears {[sim.vehicle, sim.tablet_login]
              .filter(Boolean)
              .join(" and ")} from this SIM.
          </p>
        {/if}
      {:else}
        <div>
          {#if chosen}
            <p class="mb-1 text-xs text-contrast-content/70">Farm</p>
            <div
              class="flex items-center justify-between gap-3 rounded-lg border border-base-300 px-3 py-2"
            >
              <span class="min-w-0">
                <span class="block truncate font-medium">{chosen.farm}</span>
                <span class="block truncate text-xs text-contrast-content/60"
                  >{chosen.owner}</span
                >
              </span>
              <button
                type="button"
                class="btn btn-ghost btn-xs"
                disabled={saving}
                on:click={() => (chosen = null)}>Change</button
              >
            </div>
          {:else}
            <label>
              <span class="mb-1 block text-xs text-contrast-content/70"
                >Farm</span
              >
              <input
                type="search"
                class={field}
                placeholder="Search farm, person or email"
                autocomplete="off"
                data-first
                bind:value={query}
                on:keydown={(e) => {
                  if (e.key !== "Enter") return
                  e.preventDefault()
                  if (matches.length === 1) chosen = matches[0]
                }}
              />
            </label>
            {#if query.trim()}
              <ul
                class="mt-1 divide-y divide-base-300 rounded-lg border border-base-300"
              >
                {#each matches.slice(0, MAX_RESULTS) as match (match.id)}
                  <li>
                    <button
                      type="button"
                      class="block w-full px-3 py-2 text-left hover:bg-base-200"
                      on:click={() => (chosen = match)}
                    >
                      <span class="block truncate font-medium"
                        >{match.farm}</span
                      >
                      <span
                        class="block truncate text-xs text-contrast-content/60"
                        >{match.owner}</span
                      >
                    </button>
                  </li>
                {:else}
                  <li class="px-3 py-2 text-contrast-content/60">
                    No farms match.
                  </li>
                {/each}
              </ul>
              {#if matches.length > MAX_RESULTS}
                <p class="mt-1 text-xs text-contrast-content/60">
                  {matches.length - MAX_RESULTS} more. Keep typing to narrow it down.
                </p>
              {/if}
            {/if}
          {/if}
        </div>
        <label class="block">
          <span class="mb-1 block text-xs text-contrast-content/70"
            >Tablet ID, if any</span
          >
          <input class={field} autocomplete="off" bind:value={tablet} />
        </label>
      {/if}

      {#if error}
        <p class="text-error" role="alert">{error}</p>
      {/if}
    </div>

    <div class="flex justify-end gap-2 px-5 py-3">
      <button
        type="button"
        class="rounded-lg px-4 py-2 text-sm font-medium text-contrast-content transition-colors hover:bg-base-200"
        disabled={saving}
        on:click={close}>Cancel</button
      >
      <button
        type="submit"
        class="rounded-lg bg-base-content px-4 py-2 text-sm font-medium text-base-100 transition-colors hover:bg-base-content/90 disabled:opacity-50"
        data-first={detaching ? "" : undefined}
        disabled={saving || (!detaching && !chosen)}
        >{saving ? "Saving..." : detaching ? "Detach" : "Assign"}</button
      >
    </div>
  </form>
</div>
