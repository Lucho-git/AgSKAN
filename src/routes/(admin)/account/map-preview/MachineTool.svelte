<script lang="ts">
  /**
   * The toolbox's Machine page: the farm's own machines, each with a name
   * ("Big Red"), to pick the one you are in from. A tap on one and you are
   * driving it. The pencil beside one changes it for everybody; "Add a
   * machine" at the foot puts another on the list.
   *
   * A machine that is not on the list (set up on the join screen, or on
   * the older map) heads the list as yours, with "Name it" to put it on.
   */
  import { createEventDispatcher } from "svelte"
  import { Check, ChevronLeft, Pencil, Plus, Trash2 } from "lucide-svelte"
  import vehicles from "$lib/vehicles"
  import MachinePicker from "$lib/components/mapnext/MachinePicker.svelte"
  import {
    fleetMatch,
    machineFor,
    type FarmMachine,
  } from "$lib/components/mapnext/machines"
  import { drawColour } from "$lib/components/mapnext/palette"
  import type { VehicleMarkerData } from "./liveData"

  /** What you are driving. */
  export let marker: VehicleMarkerData
  /** The machines the farm has named. */
  export let fleet: FarmMachine[] = []
  /** Looking on without an account: picks a machine, changes no list. */
  export let guest = false
  /** A trail is being laid: the machine can't change under it. */
  export let locked = false

  type Choice = {
    type: string
    colour: string
    swath: number
    name?: string
    machineId?: string
  }
  const dispatch = createEventDispatcher<{
    /** Drive this. */
    machine: Choice
    /** Put a machine on the farm's list, or change one on it. `done` is
     *  called when it is saved, or with what went wrong. */
    fleetSave: {
      id: string | null
      name: string
      type: string
      colour: string
      swath: number
      /** You are in this one: drive it as saved. */
      drive: boolean
      done: (problem?: string) => void
    }
    fleetRemove: { id: string }
  }>()

  type Draft = {
    id: string | null
    name: string
    type: string
    colour: string
    swath: number
    /** It is the machine you are in. */
    mine: boolean
  }
  let draft: Draft | null = null
  let saving = false
  let problem = ""
  let binArmed = false
  let binTimer: ReturnType<typeof setTimeout>

  $: current = fleetMatch(marker, fleet)
  $: mineSpec = machineFor(marker.type)

  /** "Header · 12 m", or just what it is for a machine that paints nothing. */
  function about(type: string, swath: number) {
    const spec = machineFor(type)
    return spec.paints ? `${spec.short} · ${swath} m` : spec.short
  }

  function drive(machine: FarmMachine) {
    if (locked) return
    dispatch("machine", {
      type: machine.type,
      colour: machine.colour,
      swath: machine.swath,
      name: machine.name,
      machineId: machine.id,
    })
  }

  function open(machine: FarmMachine | null, mine: boolean) {
    problem = ""
    binArmed = false
    draft = machine
      ? { ...machine, mine }
      : {
          id: null,
          name: "",
          // Yours, to name: as it is. Another: starts from yours.
          type: marker.type,
          colour: marker.bodyColor,
          swath: marker.swath,
          mine,
        }
  }

  function save() {
    if (!draft || saving) return
    const name = draft.name.trim().replace(/\s+/g, " ")
    if (!name) {
      // Not for the list: just what you are in today.
      if (draft.id) return
      dispatch("machine", {
        type: draft.type,
        colour: draft.colour,
        swath: draft.swath,
      })
      draft = null
      return
    }
    saving = true
    problem = ""
    dispatch("fleetSave", {
      id: draft.id,
      name,
      type: draft.type,
      colour: draft.colour,
      swath: draft.swath,
      // A new machine is the one you are in; so is yours, changed.
      drive: draft.mine || !draft.id,
      done: (wrong) => {
        saving = false
        if (wrong) problem = wrong
        else draft = null
      },
    })
  }

  function bin() {
    if (!draft?.id) return
    clearTimeout(binTimer)
    if (!binArmed) {
      binArmed = true
      binTimer = setTimeout(() => (binArmed = false), 4000)
      return
    }
    dispatch("fleetRemove", { id: draft.id })
    draft = null
  }
</script>

{#if draft}
  <!-- ── One machine: its name, and what it is ── -->
  <div class="mn-fleet-edit">
    <button type="button" class="back" on:click={() => (draft = null)}>
      <ChevronLeft size={18} /> Machines
    </button>
    <label class="name">
      <span class="lp-eyebrow">Name</span>
      <input
        type="text"
        maxlength="24"
        placeholder="Big Red"
        autocomplete="off"
        autocapitalize="words"
        enterkeyhint="done"
        bind:value={draft.name}
        on:keydown={(e) => e.key === "Enter" && save()}
      />
    </label>
    <MachinePicker
      type={draft.type}
      colour={draft.colour}
      swath={draft.swath}
      on:change={(e) => draft && (draft = { ...draft, ...e.detail })}
    />
    <div class="foot">
      {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
      <div class="row">
        {#if draft.id}
          <button
            type="button"
            class="lp-btn lp-btn-ghost bin"
            class:armed={binArmed}
            on:click={bin}
          >
            <Trash2 size={18} />
            {binArmed ? "Sure?" : "Delete"}
          </button>
        {/if}
        <button
          type="button"
          class="lp-btn lp-btn-primary"
          disabled={saving || (!!draft.id && !draft.name.trim())}
          on:click={save}
        >
          {draft.name.trim() || draft.id ? "Save" : "Use without a name"}
        </button>
      </div>
    </div>
  </div>
{:else}
  <!-- ── The farm's machines ── -->
  <div class="mn-fleet">
    {#if locked}
      <p class="mn-warning">
        A trail keeps the machine it started with. Stop the trail to change.
      </p>
    {/if}
    <p class="lp-eyebrow">Farm machines</p>
    <ul>
      {#if !current}
        <!-- What you are in is not on the list. -->
        <li class="on">
          <span class="pick">
            <span class="art">
              <svelte:component
                this={vehicles[mineSpec.type]}
                size="34px"
                bodyColor={drawColour(marker.bodyColor)}
                outlineColor="#ffffff"
                wheelColor="#15261C"
                loadColor="#F7DB5C"
              />
            </span>
            <span class="text">
              <strong>{marker.name || mineSpec.short}</strong>
              <span
                >{marker.name ? "No longer on the list" : "No name yet"}</span
              >
            </span>
            {#if guest || locked}
              <i class="tick" aria-label="Yours" title="Yours">
                <Check size={14} strokeWidth={3.5} />
              </i>
            {/if}
          </span>
          {#if !guest && !locked}
            <button
              type="button"
              class="nameit"
              on:click={() => open(null, true)}
            >
              Name it
            </button>
          {/if}
        </li>
      {/if}
      {#each fleet as machine (machine.id)}
        {@const spec = machineFor(machine.type)}
        {@const on = current?.id === machine.id}
        <li class:on>
          <button
            type="button"
            class="pick"
            aria-pressed={on}
            disabled={locked}
            on:click={() => drive(machine)}
          >
            <span class="art">
              <svelte:component
                this={vehicles[spec.type]}
                size="34px"
                bodyColor={drawColour(machine.colour)}
                outlineColor="#ffffff"
                wheelColor="#15261C"
                loadColor="#F7DB5C"
              />
            </span>
            <span class="text">
              <strong>{machine.name}</strong>
              <span>{about(machine.type, machine.swath)}</span>
            </span>
            {#if on}
              <i class="tick" aria-label="Yours" title="Yours">
                <Check size={14} strokeWidth={3.5} />
              </i>
            {/if}
          </button>
          {#if !guest && !locked}
            <button
              type="button"
              class="edit"
              aria-label="Change {machine.name}"
              title="Change"
              on:click={() => open(machine, on)}
            >
              <Pencil size={17} />
            </button>
          {/if}
        </li>
      {/each}
    </ul>
    {#if guest}
      {#if !locked}
        <MachinePicker
          type={marker.type}
          colour={marker.bodyColor}
          swath={marker.swath}
          on:change={(e) => dispatch("machine", e.detail)}
        />
      {/if}
    {:else if !locked}
      <div class="foot">
        <button
          type="button"
          class="lp-btn lp-btn-primary"
          on:click={() => open(null, false)}
        >
          <Plus size={19} /> Add a machine
        </button>
      </div>
    {/if}
  </div>
{/if}

<style>
  .mn-fleet,
  .mn-fleet-edit {
    display: grid;
    gap: 0.6rem;
  }
  .mn-fleet-edit {
    gap: 0.9rem;
  }
  ul {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: stretch;
    min-height: 58px;
    border: 1.5px solid var(--lp-line);
    border-radius: 16px;
    background: var(--lp-card);
    color: var(--lp-ink);
  }
  /* The one you are in. */
  li.on {
    border-color: var(--lp-ink);
    box-shadow: inset 0 0 0 1px var(--lp-ink);
  }
  .pick {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 11px;
    min-width: 0;
    padding: 6px 10px 6px 8px;
    border-radius: 14px;
    color: inherit;
    text-align: left;
  }
  .pick:disabled {
    opacity: 0.55;
  }
  .art {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border-radius: 12px;
    background: var(--lp-paper);
    box-shadow: 0 0 0 1px var(--lp-line);
  }
  .text {
    display: grid;
    flex: 1;
    min-width: 0;
    gap: 1px;
  }
  .text strong,
  .text span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .text strong {
    font-size: 1rem;
    font-weight: 700;
    line-height: 1.15;
  }
  .text span {
    font-size: 0.84rem;
    line-height: 1.25;
    color: var(--lp-ink-soft);
  }
  .tick {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: #1f8a4c;
    color: #fff;
  }
  /* Beside a machine: change it. A line sets it off from the row. */
  .edit {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 48px;
    border-left: 1.5px solid var(--lp-line);
    border-radius: 0 14px 14px 0;
    color: var(--lp-ink-soft);
  }
  .nameit {
    flex-shrink: 0;
    align-self: center;
    min-height: 2.5rem;
    margin-right: 8px;
    padding: 0 0.9rem;
    border-radius: 99px;
    background: var(--lp-ink);
    font-size: 0.88rem;
    font-weight: 700;
    color: var(--lp-paper);
  }
  /* The page's one action stays at the foot while the list scrolls. */
  .foot {
    position: sticky;
    bottom: -14px;
    z-index: 2;
    display: grid;
    gap: 6px;
    margin: 0 calc(-1 * var(--pad, 14px)) -14px;
    padding: 8px var(--pad, 14px) max(12px, env(safe-area-inset-bottom));
    background: var(--mn-ground, var(--lp-paper));
    box-shadow: 0 -1px 0 var(--mn-hair, var(--lp-line));
  }
  .foot .row {
    display: flex;
    gap: 8px;
  }
  .foot .lp-btn {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 3rem;
  }
  .foot .bin {
    flex: 0 0 auto;
    padding-inline: 0.9rem;
  }
  .foot .bin.armed {
    background: var(--lp-rust);
    color: #fff;
  }
  .problem {
    font-size: 0.86rem;
    font-weight: 600;
    line-height: 1.3;
    color: var(--lp-rust);
  }
  .back {
    display: flex;
    align-items: center;
    gap: 2px;
    justify-self: start;
    min-height: 2.5rem;
    margin: -4px 0 -6px -6px;
    padding: 0 10px 0 4px;
    border-radius: 99px;
    font-size: 0.9rem;
    font-weight: 700;
    color: var(--lp-ink);
  }
  .name {
    display: grid;
    gap: 0.4rem;
  }
  input {
    width: 100%;
    min-height: 3rem;
    padding: 0 14px;
    border: 1.5px solid var(--lp-line);
    border-radius: 14px;
    background: var(--lp-card);
    font-size: 1.05rem;
    font-weight: 600;
    color: var(--lp-ink);
  }
  input:focus {
    border-color: var(--lp-ink);
    outline: none;
  }
  button:focus-visible {
    outline: 2px solid var(--lp-accent-text);
    outline-offset: 2px;
  }
</style>
