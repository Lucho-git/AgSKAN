<script lang="ts">
  /**
   * The standard window for a tool that is used WITH the map (weather, and
   * the tools that follow it onto this): it never covers the map's middle
   * and never has to be closed to get at the map.
   *
   *  - On a phone it is a sheet along the bottom. Its heading is a handle:
   *    drag it down (or tap the bar) and the sheet tucks away to just that
   *    heading, which goes on saying the one thing that matters; drag it up
   *    and it opens again. It stops short of the buttons down the right
   *    edge, so those stay in reach. The map is live the whole time.
   *  - On a wider screen the same content sits in the side rail, where the
   *    toolbox is (`flat`: no frame of its own, the rail is the frame).
   *
   * `head` is what shows when it is tucked; the default slot is the rest.
   */
  import { createEventDispatcher } from "svelte"

  /** Tucked away to its heading. */
  export let tucked = false
  /** In the side rail: no frame, no handle. */
  export let flat = false
  /** What it is, for screen readers. */
  export let label = ""

  const dispatch = createEventDispatcher<{ tuck: boolean }>()

  let grab: { y: number; id: number; bar: boolean } | null = null
  function down(e: PointerEvent) {
    if (flat) return
    const target = e.target as Element
    const bar = !!target.closest(".grip")
    // (The heading's own buttons are left to be buttons.)
    if (!bar && target.closest("button, a, input")) return
    grab = { y: e.clientY, id: e.pointerId, bar }
    try {
      ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    } catch {
      // (A pointer that can't be held still gets its up.)
    }
  }
  function up(e: PointerEvent) {
    if (!grab || grab.id !== e.pointerId) return
    const moved = e.clientY - grab.y
    const next =
      moved > 18 ? true : moved < -18 ? false : grab.bar ? !tucked : tucked
    grab = null
    if (next !== tucked) {
      tucked = next
      dispatch("tuck", tucked)
    }
  }
</script>

{#if flat}
  <div class="mn-flat" aria-label={label || null}>
    <div class="head"><slot name="head" /></div>
    <slot />
  </div>
{:else}
  <section class="mn-sheet" class:tucked aria-label={label || null}>
    <div
      class="head"
      on:pointerdown={down}
      on:pointerup={up}
      on:pointercancel={() => (grab = null)}
    >
      <button
        type="button"
        class="grip"
        aria-label={tucked ? "Open it up" : "Tuck it away"}
        aria-expanded={!tucked}
      >
        <i></i>
      </button>
      <slot name="head" />
    </div>
    <div class="fold">
      <div class="body"><slot /></div>
    </div>
  </section>
{/if}

<style>
  /* Along the bottom of a phone, stopping short of the buttons down the
     right edge (78px, as the crew's card does). */
  .mn-sheet {
    position: absolute;
    right: calc(var(--mn-gap) + 78px);
    bottom: var(--mn-bottom);
    left: var(--mn-gap);
    z-index: 12;
    display: flex;
    flex-direction: column;
    max-height: min(64dvh, 34rem);
    overflow: hidden;
    border-radius: 20px;
    background: var(--lp-card);
    color: var(--lp-ink);
    box-shadow:
      0 0 0 1px var(--lp-line),
      0 20px 40px -18px rgba(10, 25, 15, 0.7);
  }
  /* The heading is the handle: a dark band, with the bar to drag it by. */
  .mn-sheet .head {
    position: relative;
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 10px;
    min-height: 58px;
    padding: 12px 6px 8px 12px;
    background: var(--mn-band, #15261c);
    color: var(--mn-band-text, #f4f1e6);
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .grip {
    position: absolute;
    top: 0;
    left: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 84px;
    height: 18px;
    transform: translateX(-50%);
  }
  .grip i {
    width: 38px;
    height: 4px;
    border-radius: 99px;
    background: var(--mn-band-soft, rgba(244, 241, 230, 0.6));
  }
  /* The rest folds away under the heading (and unfolds) smoothly. */
  .fold {
    display: grid;
    grid-template-rows: 1fr;
    min-height: 0;
    transition: grid-template-rows 0.22s ease;
  }
  .mn-sheet.tucked .fold {
    grid-template-rows: 0fr;
  }
  .body {
    display: grid;
    align-content: start;
    gap: 9px;
    min-height: 0;
    padding: 10px 12px 12px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
  }
  .mn-sheet.tucked .body {
    padding-block: 0;
    overflow: hidden;
  }
  @media (prefers-reduced-motion: reduce) {
    .fold {
      transition: none;
    }
  }

  /* In the side rail there is no frame: the rail is the frame. */
  .mn-flat {
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  .mn-flat .head {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding: 10px 6px 10px 12px;
    border-radius: 16px;
    background: var(--mn-band, #15261c);
    color: var(--mn-band-text, #f4f1e6);
  }
</style>
