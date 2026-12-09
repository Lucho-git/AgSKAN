<script lang="ts">
  /**
   * The standard window for a tool that is used WITH the map (weather, and
   * the tools that follow it onto this): it never covers the map's middle
   * and never has to be closed to get at the map.
   *
   *  - On a phone it is a sheet across the bottom, edge to edge, as a
   *    phone's own sheets are. Its heading is the handle: it follows the
   *    finger to any height, from fully open down to just the heading
   *    (which goes on saying the one thing that matters), and stays where
   *    it is let go. A tap on the bar folds it away or opens it again.
   *    The map is live the whole time.
   *  - On a wider screen the same content sits in the side rail, where the
   *    toolbox is (`flat`: no frame of its own, the rail is the frame).
   *
   * `head` is what shows when it is folded away; the default slot is the
   * rest. `height` tells whoever holds it how tall it stands, so buttons on
   * the map can ride above it.
   */
  import { createEventDispatcher } from "svelte"

  /** Folded away to its heading. */
  export let tucked = false
  /** In the side rail: no frame, no handle. */
  export let flat = false
  /** What it is, for screen readers. */
  export let label = ""
  /**
   * How much of the screen's height the body opens to (0.35 is a third of
   * it); left out, it opens all the way.
   */
  export let open: number | null = null

  const dispatch = createEventDispatcher<{ height: number }>()

  /** The most of the body that shows, in px; null is all of it. */
  let showing: number | null = open
    ? Math.round(window.innerHeight * open)
    : null
  /** The height it had before it was folded away by a tap. */
  let before: number | null = null
  let body: HTMLDivElement | null = null
  let fold: HTMLDivElement | null = null
  let dragging = false
  let grab: {
    y: number
    id: number
    from: number
    moved: boolean
    bar: boolean
  } | null = null

  /** All of the body, up to what the screen has room for. */
  const whole = () =>
    Math.min(body?.scrollHeight ?? 0, Math.round(window.innerHeight * 0.74))

  function down(e: PointerEvent) {
    if (flat) return
    const target = e.target as Element
    const bar = !!target.closest(".grip")
    // (The heading's own buttons are left to be buttons.)
    if (!bar && target.closest("button, a, input")) return
    grab = {
      y: e.clientY,
      id: e.pointerId,
      from: fold?.clientHeight ?? 0,
      moved: false,
      bar,
    }
    try {
      ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    } catch {
      // (A pointer that can't be held still gets its moves and its up.)
    }
  }
  function move(e: PointerEvent) {
    if (!grab || grab.id !== e.pointerId) return
    const by = e.clientY - grab.y
    if (!grab.moved && Math.abs(by) < 4) return
    grab.moved = true
    dragging = true
    // It follows the finger: any height between nothing and all of it.
    showing = Math.max(0, Math.min(whole(), grab.from - by))
    tucked = showing < 2
  }
  function up(e: PointerEvent) {
    if (!grab || grab.id !== e.pointerId) return
    const held = grab
    grab = null
    dragging = false
    if (!held.moved) {
      // A tap on the bar: fold it away, or bring it back as it was.
      if (!held.bar) return
      if (tucked) {
        showing = before
        tucked = false
      } else {
        before = showing
        showing = 0
        tucked = true
      }
      return
    }
    // Let go nearly shut, it shuts; nearly all open, it is simply open.
    if ((showing ?? 0) < 30) {
      // (A tap on the bar brings it back to where it was dragged from.)
      if (held.from > 30) before = held.from > whole() - 12 ? null : held.from
      showing = 0
      tucked = true
    } else if (showing !== null && showing > whole() - 12) showing = null
  }

  // Told to fold away (or open) from outside.
  $: if (tucked && showing !== 0 && !dragging) showing = 0
  $: if (!tucked && showing === 0 && !dragging) showing = before

  let tall = 0
  $: if (!flat) dispatch("height", tall)
</script>

{#if flat}
  <div class="mn-flat" aria-label={label || null}>
    <div class="head"><slot name="head" /></div>
    <slot />
  </div>
{:else}
  <section
    class="mn-sheet"
    class:tucked
    class:dragging
    aria-label={label || null}
    bind:clientHeight={tall}
  >
    <div
      class="head"
      on:pointerdown={down}
      on:pointermove={move}
      on:pointerup={up}
      on:pointercancel={up}
    >
      <button
        type="button"
        class="grip"
        aria-label={tucked ? "Open it up" : "Fold it away"}
        aria-expanded={!tucked}
      >
        <i></i>
      </button>
      <slot name="head" />
    </div>
    <div
      class="fold"
      bind:this={fold}
      style={showing === null ? "" : `max-height: ${showing}px`}
    >
      <div class="body" bind:this={body}><slot /></div>
    </div>
  </section>
{/if}

<style>
  /* Across the bottom of a phone, edge to edge. */
  .mn-sheet {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 12;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 18px 18px 0 0;
    background: var(--lp-card);
    color: var(--lp-ink);
    box-shadow: 0 -10px 30px -14px rgba(10, 25, 15, 0.7);
  }
  /* The heading is the handle: a dark band, with the bar to drag it by. */
  .mn-sheet .head {
    position: relative;
    display: flex;
    flex-shrink: 0;
    /* (A heading may have a second line: it takes the full width.) */
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
    min-height: 56px;
    padding: 12px 6px 8px max(12px, env(safe-area-inset-left));
    background: var(--mn-band, #15261c);
    color: var(--mn-band-text, #f4f1e6);
    cursor: grab;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .mn-sheet.dragging .head {
    cursor: grabbing;
  }
  .mn-sheet.tucked .head {
    padding-bottom: max(8px, env(safe-area-inset-bottom));
  }
  .grip {
    position: absolute;
    top: 0;
    left: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 96px;
    height: 18px;
    transform: translateX(-50%);
  }
  .grip i {
    width: 40px;
    height: 4px;
    border-radius: 99px;
    background: var(--mn-band-soft, rgba(244, 241, 230, 0.6));
  }
  /* What shows of the body: all of it, or as much as it has been dragged
     to. (It eases when folded by a tap; under a finger it just follows.) */
  .fold {
    display: flex;
    flex-direction: column;
    max-height: 74dvh;
    overflow: hidden;
    transition: max-height 0.2s ease;
  }
  .mn-sheet.dragging .fold {
    transition: none;
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 9px;
    min-height: 0;
    padding: 10px max(12px, env(safe-area-inset-left))
      max(12px, env(safe-area-inset-bottom));
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
  }
  /* (Cut short, it scrolls: nothing in it is squashed to fit.) */
  .body > :global(*) {
    flex-shrink: 0;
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
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
    min-width: 0;
    padding: 10px 6px 10px 12px;
    border-radius: 16px;
    background: var(--mn-band, #15261c);
    color: var(--mn-band-text, #f4f1e6);
  }
</style>
