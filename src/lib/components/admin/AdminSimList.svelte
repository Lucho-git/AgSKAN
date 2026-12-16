<!-- src/lib/components/admin/AdminSimList.svelte -->
<!-- SIMs and tablets we supply to one client: list, add, edit and remove. -->
<script lang="ts">
  import { toast } from "svelte-sonner"
  import {
    adminCostsApi,
    type ClientSim,
    type SimPlan,
  } from "$lib/api/adminCostsApi"
  import {
    SIM_PLANS,
    cleanTelstraNumber,
    formatTelstraNumber,
    simRenewal,
  } from "$lib/utils/adminCosts"
  import type { AdminBillingStore } from "$lib/utils/adminBillingStore"
  import { formatDate } from "$lib/utils/adminFormat"

  export let userId: string
  export let sims: ClientSim[]
  export let store: AdminBillingStore

  /** "new", a SIM's id, or null when the form is closed. */
  let editing: string | null = null
  let removing: string | null = null
  let saving = false
  let error = ""
  let form = blank()

  const field = "input input-sm w-full border-base-300 bg-base-100 px-2 text-xs"
  const link =
    "rounded px-1 font-medium transition-colors hover:bg-base-content/10"

  function blank(plan: SimPlan | null = "prepaid", active = "", renews = "") {
    return {
      telstra: "",
      sim: "",
      tablet: "",
      login: "",
      vehicle: "",
      plan,
      active,
      renews,
    }
  }

  function open(sim: ClientSim | null) {
    error = ""
    removing = null
    editing = sim?.id ?? "new"
    form = sim
      ? {
          telstra: formatTelstraNumber(sim.telstra_number),
          sim: sim.sim_number ?? "",
          tablet: sim.tablet_id ?? "",
          login: sim.tablet_login ?? "",
          vehicle: sim.vehicle ?? "",
          plan: sim.plan,
          active: sim.active_since ?? "",
          renews: sim.renews_on ?? "",
        }
      : blank()
  }

  async function save() {
    if (saving || !editing) return
    const telstra = cleanTelstraNumber(form.telstra)
    if (!telstra) {
      error = "Enter the full Telstra number"
      return
    }
    const details = {
      telstra_number: telstra,
      sim_number: form.sim.trim() || null,
      tablet_id: form.tablet.trim() || null,
      tablet_login: form.login.trim() || null,
      vehicle: form.vehicle.trim() || null,
      plan: form.plan,
      active_since: form.active || null,
      renews_on: form.renews || null,
    }
    saving = true
    error = ""
    try {
      if (editing === "new") {
        store.putSim(await adminCostsApi.addSim(userId, details))
        // Stays open for the next one, which usually renews the same day.
        form = blank(form.plan, form.active, form.renews)
        toast.success("SIM added")
        telstraInput?.focus()
      } else {
        store.putSim(await adminCostsApi.updateSim(editing, details))
        editing = null
        toast.success("SIM saved")
      }
    } catch (err: any) {
      error = err?.message || "Could not save the SIM"
    } finally {
      saving = false
    }
  }

  async function remove(sim: ClientSim) {
    if (saving) return
    saving = true
    try {
      await adminCostsApi.removeSim(sim.id)
      store.dropSim(sim.id)
      toast.success("SIM deleted")
    } catch (err: any) {
      toast.error(err?.message || "Could not delete the SIM")
    } finally {
      saving = false
      removing = null
    }
  }

  function renewalText(sim: ClientSim): string {
    if (!sim.renews_on && !sim.plan) return ""
    if (!sim.renews_on)
      return sim.plan === "monthly" ? "Renews monthly" : "No renewal date"
    const overdue = simRenewal(sim) === "overdue"
    return `${overdue ? "Was due" : "Renews"} ${formatDate(sim.renews_on)}`
  }

  let telstraInput: HTMLInputElement | undefined
  const focus = (node: HTMLElement) => node.focus()
</script>

{#if sims.length}
  <ul class="mt-1 divide-y divide-base-300">
    {#each sims as sim (sim.id)}
      <li class="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5">
        <span class="font-medium tabular-nums text-contrast-content"
          >{formatTelstraNumber(sim.telstra_number)}</span
        >
        {#if sim.sim_number}
          <span class="tabular-nums text-contrast-content/60"
            >SIM {sim.sim_number}</span
          >
        {/if}
        <span class="text-contrast-content"
          >{sim.tablet_id ? `Tablet ${sim.tablet_id}` : "No tablet"}{sim.vehicle
            ? `, ${sim.vehicle}`
            : ""}</span
        >
        {#if sim.tablet_login}
          <span class="text-contrast-content/60">{sim.tablet_login}</span>
        {/if}
        {#if sim.active_since}
          <span class="text-contrast-content/60"
            >Active since {formatDate(sim.active_since)}</span
          >
        {/if}
        {#if sim.plan}
          <span class="text-contrast-content/60"
            >{SIM_PLANS[sim.plan].label}, {SIM_PLANS[sim.plan].price}</span
          >
        {:else}
          <span class="text-warning">No plan set</span>
        {/if}
        <span
          class={simRenewal(sim) === "ok"
            ? "text-contrast-content/60"
            : "text-warning"}>{renewalText(sim)}</span
        >
        <span class="ml-auto flex items-center gap-1 text-contrast-content/80">
          {#if removing === sim.id}
            Delete this SIM for good?
            <button
              type="button"
              class="{link} text-error"
              disabled={saving}
              on:click={() => remove(sim)}>Delete</button
            >
            <button
              type="button"
              class={link}
              disabled={saving}
              on:click={() => (removing = null)}>Keep</button
            >
          {:else}
            <button
              type="button"
              class={link}
              aria-label="Edit SIM {formatTelstraNumber(sim.telstra_number)}"
              on:click={() => open(sim)}>Edit</button
            >
            <button
              type="button"
              class={link}
              aria-label="Delete SIM {formatTelstraNumber(sim.telstra_number)}"
              on:click={() => (removing = sim.id)}>Delete</button
            >
          {/if}
        </span>
      </li>
    {/each}
  </ul>
{:else if !editing}
  <p class="mt-1 text-contrast-content/60">None from us.</p>
{/if}

{#if editing}
  <form
    class="mt-2 rounded-lg border border-base-300 bg-base-100 p-2.5"
    on:submit|preventDefault={save}
  >
    <div
      class="grid grid-cols-2 gap-2 sm:grid-cols-4 [&_span]:mb-1 [&_span]:block [&_span]:text-contrast-content/70"
    >
      <label>
        <span>Telstra number</span>
        <input
          class={field}
          inputmode="tel"
          autocomplete="off"
          bind:value={form.telstra}
          bind:this={telstraInput}
          use:focus
        />
      </label>
      <label>
        <span>SIM number</span>
        <input class={field} autocomplete="off" bind:value={form.sim} />
      </label>
      <label>
        <span>Tablet ID, if any</span>
        <input class={field} autocomplete="off" bind:value={form.tablet} />
      </label>
      <label>
        <span>Vehicle</span>
        <input class={field} autocomplete="off" bind:value={form.vehicle} />
      </label>
      <label>
        <span>Tablet login</span>
        <input class={field} autocomplete="off" bind:value={form.login} />
      </label>
      <label>
        <span>Plan</span>
        <select
          class="select select-sm w-full border-base-300 bg-base-100 pl-2 text-xs"
          bind:value={form.plan}
        >
          <option value={null}>Not set</option>
          {#each Object.entries(SIM_PLANS) as [key, plan]}
            <option value={key}>{plan.label}, {plan.price}</option>
          {/each}
        </select>
      </label>
      <label>
        <span>Active since</span>
        <input
          class="{field} [[data-theme=skanthemedark]_&]:[color-scheme:dark]"
          type="date"
          bind:value={form.active}
        />
      </label>
      <label>
        <span>Renewal date</span>
        <input
          class="{field} [[data-theme=skanthemedark]_&]:[color-scheme:dark]"
          type="date"
          bind:value={form.renews}
        />
      </label>
    </div>
    {#if error}
      <p class="mt-2 text-error" role="alert">{error}</p>
    {/if}
    <div class="mt-2 flex gap-2">
      <button
        type="submit"
        class="btn btn-xs border-base-300 bg-base-200 hover:bg-base-300"
        disabled={saving}
        >{saving ? "Saving..." : editing === "new" ? "Add SIM" : "Save"}</button
      >
      <button
        type="button"
        class="btn btn-ghost btn-xs"
        disabled={saving}
        on:click={() => (editing = null)}
        >{editing === "new" ? "Done" : "Cancel"}</button
      >
    </div>
  </form>
{:else}
  <button
    type="button"
    class="btn btn-xs mt-1.5 border-base-300 bg-base-100 hover:bg-base-200"
    on:click={() => open(null)}>Add a SIM</button
  >
{/if}
