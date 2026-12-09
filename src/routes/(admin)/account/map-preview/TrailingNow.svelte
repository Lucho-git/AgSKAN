<script lang="ts">
  /**
   * What a trail being laid has done so far, on the bar of the machine
   * laying it: one row, and all of it a button. First the trail's colour
   * with an eye on it (filled is highlighted on the map, an outline is
   * not), then its figures. A tap anywhere on the row takes the highlight
   * off, and puts it back.
   *
   * The speed given is the average over the trail so far (the machine's
   * speed right now is in the bar's heading, and on the map).
   */
  import { createEventDispatcher } from "svelte"
  import { Eye, EyeOff } from "lucide-svelte"
  import { formatHa } from "$lib/components/mapnext/format"

  export let trail: {
    since: number
    metres: number
    ha: number
    /** The colour it is drawn in. */
    colour: string
    /** Picked out on the map. */
    lit: boolean
  }
  export let now = Date.now()

  const dispatch = createEventDispatcher<{ light: boolean }>()

  /** Ink or white, whichever reads on a colour. */
  function onColour(hex: string) {
    const n = parseInt(hex.replace("#", "").slice(0, 6), 16)
    if (Number.isNaN(n)) return "#ffffff"
    const bright =
      (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
    return bright > 0.6 ? "#15261c" : "#ffffff"
  }

  $: elapsed = Math.max(0, now - trail.since)
  $: minutes = Math.max(1, Math.round(elapsed / 60000))
  $: going =
    minutes < 60
      ? `${minutes} min`
      : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`
  $: driven =
    trail.metres >= 1000
      ? `${(trail.metres / 1000).toFixed(1)} km`
      : `${Math.round(trail.metres)} m`
  // Average speed over the trail so far. (Left out for the first half
  // minute, when it would be a guess.)
  $: kmh = elapsed >= 30000 ? trail.metres / 1000 / (elapsed / 3600000) : null
  $: average =
    kmh === null ? "" : kmh < 10 ? kmh.toFixed(1) : String(Math.round(kmh))
</script>

<!-- The whole row is the button: a tap anywhere on it takes the trail's
     highlight off the map, or puts it back. -->
<button
  type="button"
  class="laying"
  style="--c: {trail.colour}; --on: {onColour(trail.colour)}"
  aria-pressed={trail.lit}
  aria-label="{going} going, {formatHa(
    trail.ha,
  )} hectares covered, {driven} driven. {trail.lit
    ? 'The trail is highlighted on the map. Tap to take the highlight off'
    : 'Tap to highlight the trail on the map'}"
  title={trail.lit ? "Highlighted. Tap to turn off" : "Tap to highlight"}
  on:click={() => dispatch("light", !trail.lit)}
>
  <span class="eye">
    {#if trail.lit}<Eye size={19} />{:else}<EyeOff size={19} />{/if}
  </span>
  <span class="figures">
    <span>
      <b>{going}</b>
      <small>going</small>
    </span>
    <span>
      <b>{formatHa(trail.ha)} ha</b>
      <small>covered</small>
    </span>
    <span>
      <b>{driven}</b>
      <small>driven</small>
    </span>
    {#if average}
      <span>
        <b>{average} km/h</b>
        <small>average</small>
      </span>
    {/if}
  </span>
</button>

<style>
  .laying {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-width: 0;
    padding: 4px 8px 4px 4px;
    border-radius: 13px;
    background: var(--mn-block, rgba(21, 38, 28, 0.06));
    color: inherit;
    text-align: left;
  }
  /* The trail's colour, and whether it is picked out on the map. */
  .eye {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 40px;
    border-radius: 10px;
    background: var(--c);
    color: var(--on);
    box-shadow: inset 0 0 0 1.5px rgba(21, 38, 28, 0.28);
  }
  .laying[aria-pressed="false"] .eye {
    background: none;
    color: var(--lp-ink-soft);
    box-shadow: inset 0 0 0 2.5px var(--c);
  }
  .figures {
    display: grid;
    flex: 1;
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
    gap: 8px;
    min-width: 0;
  }
  .figures > span {
    display: grid;
    gap: 1px;
    min-width: 0;
  }
  b {
    overflow: hidden;
    font-family: var(--lp-display);
    font-size: 1rem;
    font-weight: 800;
    line-height: 1.15;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small {
    overflow: hidden;
    font-family: var(--lp-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: var(--lp-ink-soft);
    text-overflow: ellipsis;
    text-transform: uppercase;
  }
</style>
