<script lang="ts">
  /**
   * Choose what you're driving: the machine, its colour and, for machines
   * that work a paddock, how wide they work. Used when joining a map and
   * from the toolbox.
   *
   * The machines are in groups, one group showing at a time under a row of
   * tabs, so a whole group is on the screen at once and nothing is a long
   * scroll away. It opens on the group the machine now picked is in.
   */
  import { createEventDispatcher } from "svelte"
  import vehicles from "$lib/vehicles"
  import ColourSwatches from "./ColourSwatches.svelte"
  import WidthStepper from "./WidthStepper.svelte"
  import {
    GROUP_TAB,
    MACHINE_CATALOGUE,
    MACHINE_GROUPS,
    machineFor,
    type MachineGroup,
    type VehicleType,
  } from "./machines"
  import { drawColour, findColour } from "./palette"

  /** Saved machine type (`vehicle_marker.type`). */
  export let type: string
  /** Saved colour name (`vehicle_marker.bodyColor`). */
  export let colour: string
  /** Working width in metres. */
  export let swath: number
  /** Show the colours here (off when the screen has its own). */
  export let colours = true
  /** Show the working width here (off when the screen has its own). */
  export let width = true
  /**
   * Hold the tabs this far down the menu they scroll in (a CSS length)
   * while the machines scroll under them. Null: they scroll with the rest.
   */
  export let stick: string | null = null

  const dispatch = createEventDispatcher<{
    change: { type: VehicleType; colour: string; swath: number }
  }>()

  $: current = machineFor(type)
  $: paint = drawColour(colour)
  $: selectedLabel = findColour(colour)?.label ?? ""

  // The group on show: the picked machine's, until another tab is tapped;
  // and again whenever a different machine is picked from outside.
  let tab: MachineGroup = machineFor(type).group
  let tabFor = type
  $: if (type !== tabFor) {
    tabFor = type
    tab = machineFor(type).group
  }
  $: machines = MACHINE_CATALOGUE.filter((m) => m.group === tab)

  function chooseType(next: VehicleType) {
    if (next === current.type) return
    // A different machine starts from its own usual working width.
    dispatch("change", { type: next, colour, swath: machineFor(next).swath })
  }
</script>

<div class="mn-machine-picker">
  {#if colours}
    <div class="colours">
      <span class="lp-eyebrow">
        Colour{#if selectedLabel}<b>{selectedLabel}</b>{/if}
      </span>
      <ColourSwatches
        {colour}
        on:pick={(e) =>
          dispatch("change", { type: current.type, colour: e.detail, swath })}
      />
    </div>
  {/if}

  <div class="kinds">
    <div class="tabrow" class:stuck={stick !== null} style:top={stick}>
      <div class="tabs" role="tablist" aria-label="Kinds of machine">
        {#each MACHINE_GROUPS as group (group)}
          <button
            type="button"
            role="tab"
            aria-selected={tab === group}
            aria-label={group}
            class:has={current.group === group}
            on:click={() => (tab = group)}
          >
            {GROUP_TAB[group]}
          </button>
        {/each}
      </div>
    </div>
    <div class="machines" role="tabpanel" aria-label={tab}>
      {#each machines as option (option.type)}
        <button
          type="button"
          class="machine"
          class:selected={current.type === option.type}
          aria-pressed={current.type === option.type}
          on:click={() => chooseType(option.type)}
        >
          <span class="art">
            <svelte:component
              this={vehicles[option.type]}
              size="42px"
              bodyColor={current.type === option.type ? paint : "#9AA39B"}
              outlineColor="#ffffff"
              wheelColor="#15261C"
              loadColor="#F7DB5C"
            />
          </span>
          <span class="name">{option.label}</span>
        </button>
      {/each}
    </div>
  </div>

  {#if width}
    <div class="width">
      <span class="about">
        <span class="lp-eyebrow">Working width</span>
        <span class="note">
          {current.paints
            ? "How wide a trail it paints"
            : "Only if you start a trail in it"}
        </span>
      </span>
      <WidthStepper
        {swath}
        on:set={(e) =>
          dispatch("change", { type: current.type, colour, swath: e.detail })}
      />
    </div>
  {/if}
</div>

<style>
  .mn-machine-picker {
    display: grid;
    gap: 0.9rem;
    /* (So the tabs can tell how much room they have.) */
    container-type: inline-size;
  }
  /* The name of the colour that is picked, beside the heading. */
  .colours .lp-eyebrow b {
    margin-left: 0.6em;
    padding: 0.15em 0.6em;
    border-radius: 99px;
    background: var(--lp-ink);
    color: var(--lp-paper);
    font-weight: 700;
  }
  .colours,
  .kinds {
    display: grid;
    gap: 0.45rem;
  }
  .kinds {
    gap: 0.55rem;
  }
  /* Held in place: a strip of the menu's own ground behind them, edge to
     edge, so the machines pass out of sight under it. */
  .tabrow.stuck {
    position: sticky;
    z-index: 2;
    margin: -0.35rem calc(-1 * var(--pad, 0px));
    padding: 0.35rem var(--pad, 0px);
    background: var(--mn-ground, var(--lp-paper));
  }
  /* One row of tabs, sharing the width: no scrolling sideways. */
  .tabs {
    display: flex;
    gap: 2px;
    padding: 3px;
    border-radius: 0.85rem;
    background: var(--lp-paper);
    box-shadow: 0 0 0 1px var(--lp-line);
  }
  .tabs button {
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 2.35rem;
    padding: 0 0.3rem;
    border-radius: 0.65rem;
    font-size: 0.8rem;
    font-weight: 700;
    line-height: 1;
    white-space: nowrap;
    color: var(--lp-ink-soft);
  }
  .tabs button[aria-selected="true"] {
    background: var(--lp-ink);
    color: var(--lp-paper);
  }
  /* The group the picked machine is in, while another is being looked at. */
  .tabs button.has:not([aria-selected="true"])::after {
    content: "";
    position: absolute;
    bottom: 4px;
    left: 50%;
    width: 5px;
    height: 5px;
    margin-left: -2.5px;
    border-radius: 50%;
    background: var(--lp-ink);
  }
  /* (Room for two rows, so the page doesn't jump about between tabs.) */
  .machines {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-content: start;
    gap: 0.4rem;
    min-height: 10.6rem;
  }
  .machine {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.1rem;
    min-height: 5.1rem;
    padding: 0.3rem 0.25rem 0.4rem;
    border: 1.5px solid var(--lp-line);
    border-radius: 1rem;
    background: var(--lp-card);
    color: var(--lp-ink);
  }
  .machine.selected {
    border-color: var(--lp-ink);
    box-shadow: inset 0 0 0 1.5px var(--lp-ink);
  }
  .art {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 46px;
  }
  .name {
    font-size: 0.78rem;
    font-weight: 600;
    line-height: 1.15;
    text-align: center;
    text-wrap: balance;
  }
  .width {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.8rem;
    padding: 0.5rem 0.5rem 0.5rem 0.8rem;
    border-radius: 1rem;
    background: var(--lp-paper);
    box-shadow: 0 0 0 1px var(--lp-line);
  }
  .about {
    display: grid;
    gap: 0.1rem;
  }
  .note {
    font-size: 0.85rem;
    line-height: 1.35;
    color: var(--lp-ink-soft);
  }
  button:focus-visible {
    outline: 2px solid var(--lp-accent-text);
    outline-offset: 2px;
  }
  /* Six tabs in less room: closer together, then three to a row. */
  @container (max-width: 309px) {
    .tabs {
      gap: 0;
    }
    .tabs button {
      padding: 0 0.1rem;
      font-size: 0.75rem;
    }
  }
  @container (max-width: 262px) {
    .tabs {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
</style>
