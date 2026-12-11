<script lang="ts">
  /** The machine colours in a row: tap one to paint the machine with it. */
  import { createEventDispatcher } from "svelte"
  import { VEHICLE_PALETTE, findColour } from "./palette"

  /** Saved colour name (`vehicle_marker.bodyColor`). */
  export let colour: string

  const dispatch = createEventDispatcher<{ pick: string }>()
  $: selected = findColour(colour)?.id ?? null
</script>

<div class="mn-swatches">
  {#each VEHICLE_PALETTE as option}
    <button
      type="button"
      class:selected={selected === option.id}
      style="--swatch: {option.value}"
      aria-label={option.label}
      title={option.label}
      aria-pressed={selected === option.id}
      on:click={() => dispatch("pick", option.id)}
    ></button>
  {/each}
</div>

<style>
  /* Nine across, whatever the width: they share the row. */
  .mn-swatches {
    display: grid;
    grid-template-columns: repeat(9, minmax(0, 1fr));
    gap: 0.25rem;
    max-width: var(--swatch-row, 25.4rem);
  }
  button {
    width: 100%;
    aspect-ratio: 1;
    border: 3px solid var(--lp-card);
    border-radius: 50%;
    background: var(--swatch);
    box-shadow: 0 0 0 1.5px var(--lp-line);
  }
  button.selected {
    box-shadow: 0 0 0 2.5px var(--lp-ink);
  }
  button:focus-visible {
    outline: 2px solid var(--lp-accent-text);
    outline-offset: 2px;
  }
</style>
