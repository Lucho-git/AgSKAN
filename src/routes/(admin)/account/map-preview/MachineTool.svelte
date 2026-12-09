<script lang="ts">
  /**
   * The toolbox's Machine page: the farm's own machines, each with a name
   * ("Big Red"), to pick the one you are in from. A tap on one and you are
   * driving it. The pencil beside one changes it for everybody; "Add a
   * machine" at the foot puts another on the list.
   *
   * A machine that is not on the list (set up on the join screen, or on
   * the older map) heads the list as yours, with "Name it" to put it on.
   *
   * Changing one, the machine itself stays in view: its picture, name and
   * colours hold at the top and its working width and Save at the foot,
   * while the kinds of machine scroll between them.
   */
  import { createEventDispatcher, onDestroy } from "svelte"
  import { get } from "svelte/store"
  import { Check, ChevronLeft, Pencil, Plus, Trash2 } from "lucide-svelte"
  import vehicles from "$lib/vehicles"
  import ColourSwatches from "$lib/components/mapnext/ColourSwatches.svelte"
  import MachinePicker from "$lib/components/mapnext/MachinePicker.svelte"
  import WidthStepper from "$lib/components/mapnext/WidthStepper.svelte"
  import {
    fleetMatch,
    machineFor,
    type FarmMachine,
  } from "$lib/components/mapnext/machines"
  import { drawColour } from "$lib/components/mapnext/palette"
  import type { VehicleMarkerData } from "./liveData"
  import { sheetTall } from "./sheetDrag"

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
  $: draftSpec = machineFor(draft?.type)

  // On a phone the menu is a sheet along the bottom, as tall as it was last
  // left. Changing a machine wants room (the machine, the kinds to choose
  // from, the width), so the sheet stands tall for it and goes back after:
  // unless it was dragged meanwhile, when it stays where it was put.
  let raised: { from: number | null; to: number } | null = null
  /** How tall the part that stays at the top is: the tabs stop under it. */
  let topH = 0
  function raise() {
    if (raised || typeof window === "undefined") return
    const from = get(sheetTall)
    const to = Math.round(window.innerHeight * 0.88)
    if (from !== null && from >= to - 40) return
    raised = { from, to }
    sheetTall.set(to)
  }
  function lower() {
    if (!raised) return
    if (get(sheetTall) === raised.to) sheetTall.set(raised.from)
    raised = null
  }
  $: if (draft) raise()
  else lower()
  onDestroy(lower)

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
    <!-- The machine being changed: stays put while the rest scrolls. -->
    <div class="top" bind:offsetHeight={topH}>
      <div class="who">
        <span class="art big">
          <svelte:component
            this={vehicles[draftSpec.type]}
            size="44px"
            bodyColor={drawColour(draft.colour)}
            outlineColor="#ffffff"
            wheelColor="#15261C"
            loadColor="#F7DB5C"
          />
        </span>
        <label class="name">
          <input
            type="text"
            maxlength="24"
            placeholder="Name, like Big Red"
            aria-label="Name"
            autocomplete="off"
            autocapitalize="words"
            enterkeyhint="done"
            bind:value={draft.name}
            on:keydown={(e) => e.key === "Enter" && save()}
          />
          <span class="kind">{draftSpec.label}</span>
        </label>
      </div>
      <ColourSwatches
        colour={draft.colour}
        on:pick={(e) => draft && (draft = { ...draft, colour: e.detail })}
      />
    </div>
    <MachinePicker
      colours={false}
      width={false}
      stick="calc(var(--mn-bar-top, 14px) - 14px + {Math.max(0, topH - 1)}px)"
      type={draft.type}
      colour={draft.colour}
      swath={draft.swath}
      on:change={(e) => draft && (draft = { ...draft, ...e.detail })}
    />
    <div class="foot">
      {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
      <div class="wide">
        <span class="lp-eyebrow">Working width</span>
        <WidthStepper
          small
          swath={draft.swath}
          on:set={(e) => draft && (draft = { ...draft, swath: e.detail })}
        />
      </div>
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
  /* (Where the menu is the full height of the screen, down the side, the
     page fills it and its foot rests on the bottom.) */
  .mn-fleet,
  .mn-fleet-edit {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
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
    margin: auto calc(-1 * var(--pad, 14px)) -14px;
    padding: 8px var(--pad, 14px) max(12px, env(safe-area-inset-bottom));
    background: var(--mn-ground, var(--lp-paper));
    box-shadow: 0 -1px 0 var(--mn-hair, var(--lp-line));
  }
  .foot .row {
    display: flex;
    gap: 8px;
  }
  /* The working width, on the foot with Save: always in reach. */
  .foot .wide {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.8rem;
    min-height: 44px;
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
    align-self: flex-start;
    min-height: 2.5rem;
    margin: -4px 0 -10px -6px;
    padding: 0 10px 0 4px;
    border-radius: 99px;
    font-size: 0.9rem;
    font-weight: 700;
    color: var(--lp-ink);
  }
  /* The machine being changed holds under the tool's heading. */
  .top {
    position: sticky;
    top: calc(var(--mn-bar-top, 14px) - 14px);
    z-index: 3;
    display: grid;
    gap: 9px;
    margin: 0 calc(-1 * var(--pad, 14px));
    padding: 8px var(--pad, 14px) 10px;
    background: var(--mn-ground, var(--lp-paper));
    box-shadow: 0 1px 0 var(--mn-hair, var(--lp-line));
    --swatch-row: 21rem;
  }
  .who {
    display: flex;
    align-items: center;
    gap: 11px;
  }
  .art.big {
    width: 58px;
    height: 58px;
    border-radius: 15px;
  }
  .name {
    display: grid;
    flex: 1;
    min-width: 0;
    gap: 3px;
  }
  .kind {
    overflow: hidden;
    padding-left: 2px;
    font-size: 0.82rem;
    line-height: 1.2;
    color: var(--lp-ink-soft);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  input {
    width: 100%;
    min-height: 2.6rem;
    padding: 0 12px;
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
