<script lang="ts">
  /**
   * The bar for your own machine, picked on the map. It is for what you do
   * with the machine while driving, each a symbol in the bar's heading:
   * lock the map to it (north up, or turning with it), put a word out to
   * the crew, and change the machine (which one, its colour, its width:
   * that is a setting, and opens in the toolbox). Under the heading, while
   * a trail is being laid, its figures.
   */
  import { createEventDispatcher } from "svelte"
  import {
    LocateFixed,
    Navigation,
    RadioTower,
    Settings2,
    X,
  } from "lucide-svelte"
  import vehicles from "$lib/vehicles"
  import { machineFor } from "$lib/components/mapnext/machines"
  import { drawColour } from "$lib/components/mapnext/palette"
  import type { FollowMode } from "./liveEngine"
  import type { VehicleMarkerData } from "./liveData"
  import TrailingNow from "./TrailingNow.svelte"

  export let marker: VehicleMarkerData
  /** How the map is following this machine now. */
  export let follow: FollowMode = "free"
  /** A word is being broadcast from this machine. */
  export let broadcasting = false
  export let guest = false
  /** The trail being laid, in figures. */
  export let trail: {
    since: number
    metres: number
    ha: number
    colour: string
    lit: boolean
  } | null = null
  export let now = Date.now()
  /** The operation this machine is on, trail or no trail. */
  export let operation = ""

  const dispatch = createEventDispatcher<{
    close: void
    /** Lock the map to the machine this way (or "free" to let go). */
    follow: FollowMode
    broadcast: void
    /** Open the machine's settings in the toolbox. */
    machine: void
    /** Highlight the trail being laid, or take the highlight off. */
    light: boolean
  }>()

  $: machine = machineFor(marker.type)
</script>

<div
  class="mn-card mn-menu mn-vbar own"
  style="--accent: {drawColour(marker.bodyColor)}"
>
  <div class="head">
    <span class="art">
      <svelte:component
        this={vehicles[machine.type]}
        size="36px"
        bodyColor={drawColour(marker.bodyColor)}
        outlineColor="#ffffff"
        wheelColor="#15261C"
        loadColor="#F7DB5C"
      />
    </span>
    <div class="about">
      <h2>
        <span class="who">You</span>
        <small class="kind">{machine.short}</small>
      </h2>
      <!-- What you are on (a dot in the trail's colour beats while one is
           being laid), and how wide the machine works. -->
      <p class="doing">
        {#if trail}<i style="background: {trail.colour}"></i>{/if}
        {#if operation}<b>{operation}</b>{/if}
        <span>{marker.swath} m wide</span>
      </p>
    </div>
    <button
      type="button"
      class="act"
      class:on={follow === "follow"}
      aria-pressed={follow === "follow"}
      aria-label="Track: keep the map on your machine, north up"
      title="Track"
      on:click={() =>
        dispatch("follow", follow === "follow" ? "free" : "follow")}
    >
      <LocateFixed size={20} />
    </button>
    <button
      type="button"
      class="act"
      class:on={follow === "cab"}
      aria-pressed={follow === "cab"}
      aria-label="Track heading: the map turns with your machine"
      title="Track heading"
      on:click={() => dispatch("follow", follow === "cab" ? "free" : "cab")}
    >
      <Navigation size={20} fill={follow === "cab" ? "currentColor" : "none"} />
    </button>
    {#if !guest}
      <button
        type="button"
        class="act"
        class:live={broadcasting}
        aria-label={broadcasting
          ? "Broadcasting. Open the broadcast"
          : "Broadcast to the crew"}
        title="Broadcast"
        on:click={() => dispatch("broadcast")}
      >
        <RadioTower size={20} />
      </button>
      <button
        type="button"
        class="act change"
        aria-label="Change your machine"
        title="Change machine"
        on:click={() => dispatch("machine")}
      >
        <Settings2 size={20} />
      </button>
    {/if}
    <button
      type="button"
      class="mn-icon-button"
      aria-label="Close"
      on:click={() => dispatch("close")}
    >
      <X size={22} />
    </button>
  </div>

  {#if trail}
    <TrailingNow {trail} {now} on:light={(e) => dispatch("light", e.detail)} />
  {/if}
</div>
