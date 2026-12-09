<script lang="ts">
  /**
   * Who is driving, in the toolbox's place: the side rail on a wide
   * screen, a sheet along the bottom of a phone. The map stays in view
   * beside it (it does not cover the screen, and nothing fades over it).
   *
   * On the way into the map it is one question: "Is this you?", the name
   * (two lines of it at most) over Yes and No, kept short so the names
   * under it are in view. Yes counts down and says itself, or waits to be
   * tapped (the Map tool's choice). No, or touching anything else, stops
   * the count; No turns it into the list.
   *
   * The list (after No, from Profile, or before a trail when nobody is set)
   * is the farm's names to pick from: a short row each, the name on one
   * line, and who is using it beside the name or under it, whichever fits.
   * The box at the foot stays put: typing in it narrows the list, and Add
   * puts a new name on it. A name that is added goes on the list and no
   * more: it is picked with a tap, as any other. Opened from the toolbox,
   * names can be taken off the list too.
   */
  import { createEventDispatcher } from "svelte"
  import { cubicOut } from "svelte/easing"
  import { fly } from "svelte/transition"
  import { ArrowLeft, Check, Plus, Trash2, X } from "lucide-svelte"
  import type { Operator } from "$lib/stores/operatorStore"

  /** A wide screen: it takes the side rail's place. */
  export let wide = false
  /** A phone whose menus are down the side: so is this. */
  export let side = false
  /** Opened from the toolbox: a way back to it. */
  export let back = false
  /** The farm's profiles. */
  export let operators: Operator[] = []
  /** The profile that is set (or on offer), by name. */
  export let current = ""
  /** Opened as the question "Is this you?" (on the way into the map). */
  export let ask = false
  /** Seconds until the offer says yes by itself; 0 for no count. */
  export let countdown = 0
  export let total = 10
  export let busy = false
  /** Asked because a trail is about to start: picking one starts it. */
  export let forTrail = false
  /** Opened to look after the list: names can be taken off it. */
  export let manage = false

  const dispatch = createEventDispatcher<{
    /** Carry on as the current profile. */
    confirm: void
    /** Something else was touched: stop counting down. */
    hold: void
    pick: Operator
    /** Put a new name on the list (it is not picked). */
    add: string
    /** Take a name off the list, or put it back. */
    remove: Operator
    restore: Operator
    close: void
    back: void
  }>()

  let name = ""

  // It slides in from the edge it rests on (up from the bottom of a
  // phone, in from the side of a wide screen), solid all the way: nothing
  // fades. It goes at once.
  const still =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches

  // It opened as a question (a count was running), and No hasn't been said.
  // (Stopping the count by touching the list leaves the question where it
  // is, so nothing moves under a finger.)
  let offered = false
  let declined = false
  $: if (ask || countdown > 0) offered = true
  $: asking = !!current && offered && !declined

  const same = (a: string, b: string) =>
    a.trim().toLowerCase() === b.trim().toLowerCase()
  $: others = operators.filter((choice) => !same(choice.name, current))
  // What is typed in the box at the foot narrows the list.
  $: needle = name.trim().toLowerCase()
  $: shown = needle
    ? others.filter((choice) => choice.name.toLowerCase().includes(needle))
    : others
  // (Letters and figures only: "Lachie (Support)" is LS, not L and a
  // bracket.)
  const initials = (who: string) =>
    who
      .split(/\s+/)
      .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ""))
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0].toUpperCase())
      .join("") || "?"
  /** The heading's height: the scroll bar starts under it. */
  let headH = 0

  function no() {
    declined = true
    dispatch("hold")
  }
  // A new name goes on the list; it is marked there for a moment, to be
  // found and tapped. (One that is on the list already is only marked.)
  let added = ""
  let addedTimer: ReturnType<typeof setTimeout> | undefined
  function add() {
    const wanted = name.trim()
    if (!wanted || busy) return
    if (!operators.some((choice) => same(choice.name, wanted)))
      dispatch("add", wanted)
    added = wanted
    clearTimeout(addedTimer)
    addedTimer = setTimeout(() => (added = ""), 6000)
    name = ""
  }

  // Taking a name off: asked on its own row first, and undone from a line
  // under the list for a while after.
  let removing: string | null = null
  let removed: Operator | null = null
  let removedTimer: ReturnType<typeof setTimeout> | undefined
  function remove(choice: Operator) {
    removing = null
    removed = choice
    clearTimeout(removedTimer)
    removedTimer = setTimeout(() => (removed = null), 8000)
    dispatch("remove", choice)
  }
  function restore() {
    if (!removed) return
    dispatch("restore", removed)
    removed = null
  }
</script>

<div
  class="mn-profile"
  class:wide={wide || side}
  class:side={side && !wide}
  role="dialog"
  aria-label="Who's driving"
  style:--mn-bar-top={headH ? `${headH}px` : null}
  in:fly|global={{
    x: wide || side ? -40 : 0,
    y: wide || side ? 0 : 60,
    opacity: 1,
    duration: still ? 0 : 200,
    easing: cubicOut,
  }}
>
  <div class="inner">
    <header bind:offsetHeight={headH}>
      {#if back}
        <button
          type="button"
          class="mn-icon-button back"
          aria-label="Back to the toolbox"
          on:click={() => dispatch("back")}
        >
          <ArrowLeft size={22} />
        </button>
      {/if}
      <h1>{asking ? "Is this you?" : "Who's driving?"}</h1>
      <button
        type="button"
        class="mn-icon-button"
        aria-label="Close"
        on:click={() => dispatch("close")}
      >
        <X size={24} />
      </button>
    </header>

    {#if asking}
      <div class="offer">
        <div class="who">
          <span class="face">{initials(current)}</span>
          <b title={current}>{current}</b>
        </div>
        <div class="ans">
          <button
            type="button"
            class="me"
            disabled={busy}
            on:click={() => dispatch("confirm")}
          >
            {#if countdown > 0}
              <span
                class="count"
                style="width: {(countdown / total) * 100}%"
                aria-hidden="true"
              ></span>
            {/if}
            <span class="go">
              <Check size={20} strokeWidth={3} />
              Yes{countdown > 0 ? ` · ${countdown}` : ""}
            </span>
          </button>
          <button type="button" class="no" on:click={no}>No</button>
        </div>
      </div>
    {/if}

    <div class="rest" on:pointerdown={() => dispatch("hold")}>
      {#if (current && !asking) || others.length}
        <p class="lp-eyebrow">
          {asking ? "Someone else" : "Pick a name"}
        </p>
        <div class="people">
          {#if current && !asking && (!needle || current
                .toLowerCase()
                .includes(needle))}
            <!-- The one that is set (or was offered): first in the list. -->
            <button
              type="button"
              class="me"
              class:set={!offered}
              disabled={busy}
              on:click={() => dispatch("confirm")}
            >
              <span class="face">{initials(current)}</span>
              <span class="named"><b title={current}>{current}</b></span>
              {#if !offered}
                <i><Check size={14} strokeWidth={3} /> Current</i>
              {/if}
            </button>
          {/if}
          {#each shown as choice (choice.id)}
            {#if removing === choice.id}
              <div class="ask">
                <b>Remove {choice.name}?</b>
                <button
                  type="button"
                  class="yes"
                  disabled={busy}
                  on:click={() => remove(choice)}
                >
                  Remove
                </button>
                <button type="button" on:click={() => (removing = null)}>
                  Keep
                </button>
              </div>
            {:else}
              <div class="row" class:new={same(choice.name, added)}>
                <button
                  type="button"
                  class="pick"
                  disabled={busy}
                  on:click={() => dispatch("pick", choice)}
                >
                  <span class="face" style="--c: {choice.color || '#60a5fa'}">
                    {initials(choice.name)}
                  </span>
                  <span class="named">
                    <b title={choice.name}>{choice.name}</b>
                    {#if choice.in_use_by}
                      <small title="In use by {choice.in_use_by}">
                        In use by {choice.in_use_by}
                      </small>
                    {/if}
                  </span>
                  {#if same(choice.name, added)}<i>Added</i>{/if}
                </button>
                {#if manage && !choice.in_use_by}
                  <button
                    type="button"
                    class="bin"
                    aria-label="Remove {choice.name}"
                    title="Remove {choice.name}"
                    disabled={busy}
                    on:click={() => (removing = choice.id)}
                  >
                    <Trash2 size={17} />
                  </button>
                {/if}
              </div>
            {/if}
          {/each}
        </div>
        {#if needle && !shown.length}
          <p class="lead">Nobody by that name yet. Add puts it on the list.</p>
        {/if}
      {/if}
      {#if removed}
        <p class="undo">
          {removed.name} removed.
          <button type="button" on:click={restore}>Undo</button>
        </p>
      {/if}
    </div>

    <!-- A new name, or part of one to find: stays put at the foot. -->
    <div class="foot">
      <form on:submit|preventDefault={add}>
        <input
          type="text"
          bind:value={name}
          placeholder={operators.length > 6
            ? "Find or add a name"
            : operators.length
              ? "Add a new name"
              : "Your name"}
          aria-label="Find a name, or add a new one"
          autocomplete="off"
          maxlength="40"
          on:focus={() => dispatch("hold")}
        />
        <button
          type="submit"
          class="lp-btn lp-btn-primary"
          disabled={busy || !name.trim()}
        >
          <Plus size={18} strokeWidth={3} /> Add
        </button>
      </form>
      {#if forTrail}
        <p class="lead">The trail is signed with this name.</p>
      {/if}
    </div>
  </div>
</div>

<style>
  /* A sheet along the bottom of a phone… */
  .mn-profile {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 50;
    display: flex;
    justify-content: center;
    max-height: 88dvh;
    overflow-y: auto;
    overscroll-behavior: contain;
    border-radius: 18px 18px 0 0;
    background: var(--lp-paper);
    color: var(--lp-ink);
    box-shadow: 0 -10px 30px -14px rgba(10, 25, 15, 0.7);
  }
  /* (Its scroll bar starts under the heading: see menus.css. The strip
     beside the heading is the heading's colour.) */
  @media (hover: hover) and (pointer: fine) {
    @supports selector(::-webkit-scrollbar) {
      .mn-profile {
        scrollbar-width: auto;
        scrollbar-color: auto;
        background-image: linear-gradient(
          var(--mn-band, #15261c),
          var(--mn-band, #15261c)
        );
        background-repeat: no-repeat;
        background-size: 100% var(--mn-bar-top, 0px);
      }
    }
  }
  /* …and the side rail's place on a wide screen. */
  .mn-profile.wide {
    top: 0;
    right: auto;
    width: min(340px, 100%);
    max-height: none;
    border-radius: 0;
    box-shadow:
      1px 0 0 var(--lp-line),
      14px 0 34px -22px rgba(10, 25, 15, 0.75);
  }
  /* Down the side of a phone: as wide as the other side menus. */
  .mn-profile.side {
    width: var(--mn-side, min(84vw, 20rem));
    border-radius: 0 22px 22px 0;
    box-shadow: 18px 0 50px -20px rgba(10, 25, 15, 0.7);
  }
  .inner {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: min(30rem, 100%);
    height: max-content;
    padding: 0 14px;
  }
  .wide .inner {
    min-height: 100%;
  }
  /* Its heading: the dark band the other menus have. */
  header {
    position: sticky;
    top: 0;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin: 0 -14px;
    padding: 8px 8px 8px 14px;
    background: var(--mn-band, #15261c);
    color: var(--mn-band-text, #f4f1e6);
  }
  .wide header {
    padding-top: max(8px, env(safe-area-inset-top));
  }
  header .mn-icon-button {
    flex-shrink: 0;
    color: inherit;
  }
  header .back {
    margin-left: -10px;
  }
  header h1 {
    flex: 1;
    min-width: 0;
  }
  h1 {
    font-family: var(--lp-display);
    font-size: 1.2rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1.1;
  }
  .face {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: var(--c, var(--lp-ink));
    box-shadow: inset 0 0 0 1.5px rgba(21, 38, 28, 0.35);
    font-family: var(--lp-display);
    font-size: 0.74rem;
    font-weight: 800;
    color: #15261c;
  }

  /* ── The question: the name, then Yes or No. Short, so the names under
     it are in view. ── */
  .offer {
    display: grid;
    gap: 9px;
    margin-top: 2px;
    padding: 10px;
    border: 2px solid #15261c;
    border-radius: 16px;
    background: var(--lp-yellow);
    color: #15261c;
  }
  .who {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .who .face {
    width: 38px;
    height: 38px;
    background: #15261c;
    box-shadow: none;
    font-size: 0.92rem;
    color: var(--lp-yellow);
  }
  /* (A long name takes a second line, and is cut short after it; the
     whole of it is on its title.) */
  .who b {
    display: -webkit-box;
    min-width: 0;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    font-family: var(--lp-display);
    font-size: 1.2rem;
    font-weight: 800;
    letter-spacing: -0.01em;
    line-height: 1.12;
    overflow-wrap: anywhere;
  }
  .ans {
    display: grid;
    grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr);
    gap: 7px;
  }
  .ans button {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 46px;
    overflow: hidden;
    border: 2px solid #15261c;
    border-radius: 12px;
    font-size: 1.05rem;
    font-weight: 800;
  }
  .ans .me {
    background: #15261c;
    color: #fbf8ee;
  }
  .ans .no {
    background: #fbf8ee;
    color: #15261c;
  }
  .ans .count {
    position: absolute;
    inset: 0 auto 0 0;
    background: rgba(255, 255, 255, 0.2);
    transition: width 1s linear;
  }
  .ans .go {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  /* ── The list, and a new name ── */
  .rest {
    display: grid;
    flex: 1 0 auto;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: 7px;
  }
  .people {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(12rem, 100%), 1fr));
    gap: 4px;
  }
  /* A short row each: the face, then the name on one line. */
  .people .me,
  .people .pick {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    min-height: 44px;
    padding: 4px 10px 4px 6px;
    border: 1px solid var(--lp-line);
    border-radius: 12px;
    background: var(--lp-card);
    color: var(--lp-ink);
    text-align: left;
  }
  /* The name, and who is using it: side by side where both fit, the
     second under the first where they don't. Neither wraps. */
  .named {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: 8px;
    min-width: 0;
  }
  /* A name, and (looking after the list) the bin beside it. */
  .row {
    display: flex;
    gap: 6px;
    min-width: 0;
  }
  .row .pick {
    flex: 1;
    min-width: 0;
  }
  .row .bin {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 42px;
    border: 1px solid var(--lp-line);
    border-radius: 12px;
    background: var(--lp-card);
    color: var(--lp-rust);
  }
  .row .bin:hover:not(:disabled) {
    border-color: var(--lp-rust);
  }
  /* Just added: marked, so it is found and tapped. */
  .row.new .pick {
    border-color: #1f8a4c;
    box-shadow: inset 0 0 0 1px #1f8a4c;
  }
  .row.new .pick i {
    flex-shrink: 0;
    padding: 2px 8px;
    border-radius: 99px;
    background: #1f8a4c;
    font-size: 0.7rem;
    font-style: normal;
    font-weight: 700;
    color: #fff;
    animation: added 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) both;
  }
  @keyframes added {
    from {
      opacity: 0;
      transform: scale(0.5);
    }
  }
  /* "Remove Dave?" in the row's own place. */
  .ask {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 3px 4px 3px 12px;
    border: 1px solid var(--lp-rust);
    border-radius: 12px;
    background: var(--lp-card);
  }
  .ask b {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 0.92rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ask button {
    flex-shrink: 0;
    min-height: 36px;
    padding: 0 11px;
    border: 1.5px solid var(--lp-line);
    border-radius: 12px;
    font-size: 0.88rem;
    font-weight: 700;
    color: var(--lp-ink);
  }
  .ask .yes {
    border-color: var(--lp-rust);
    background: var(--lp-rust);
    color: #fff;
  }
  .undo {
    font-size: 0.9rem;
    font-weight: 600;
    color: var(--lp-ink-soft);
  }
  .undo button {
    min-height: 2.4rem;
    padding: 0 6px;
    font-weight: 800;
    color: var(--lp-ink);
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .people .named b {
    flex: 1 1 auto;
    max-width: 100%;
    overflow: hidden;
    font-size: 0.95rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .people .named small {
    flex: 0 1 auto;
    max-width: 100%;
    overflow: hidden;
    font-size: 0.7rem;
    font-weight: 600;
    line-height: 1.25;
    color: var(--mn-inuse, #a05a00);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  :global(.mn[data-ui="dark"]) .people .named small,
  :global(.mn[data-ui="classic"]) .people .named small {
    --mn-inuse: #f0a53a;
  }
  .people .me:hover:not(:disabled),
  .people .pick:hover:not(:disabled) {
    border-color: var(--lp-ink);
  }
  .people .me.set {
    border-color: var(--lp-ink);
    box-shadow: inset 0 0 0 1px var(--lp-ink);
  }
  .people .me .face {
    background: var(--lp-yellow);
  }
  .people .me i {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    padding: 2px 8px;
    border-radius: 99px;
    background: var(--lp-ink);
    font-size: 0.7rem;
    font-style: normal;
    font-weight: 700;
    color: var(--lp-paper);
  }
  .people button:disabled,
  .ans .me:disabled {
    opacity: 0.6;
  }
  /* The box for a new name stays at the foot while the names scroll. */
  .foot {
    position: sticky;
    bottom: 0;
    z-index: 1;
    display: grid;
    gap: 6px;
    margin: 0 -14px;
    padding: 8px 14px max(12px, env(safe-area-inset-bottom));
    background: var(--lp-paper);
    box-shadow: 0 -1px 0 var(--lp-line);
  }
  form {
    display: flex;
    gap: 7px;
  }
  input {
    flex: 1;
    width: 0;
    min-width: 0;
    min-height: 2.75rem;
    padding: 0 12px;
    border: 1.5px solid var(--lp-line);
    border-radius: 12px;
    background: var(--lp-card);
    font-size: 1rem;
    color: var(--lp-ink);
  }
  input:focus {
    border-color: var(--lp-ink);
    outline: none;
  }
  form .lp-btn {
    min-height: 2.75rem;
    padding-inline: 0.9rem;
  }
  .lead {
    font-size: 0.8rem;
    line-height: 1.35;
    color: var(--lp-ink-faint);
  }
  @media (prefers-reduced-motion: reduce) {
    .ans .count {
      transition: none;
    }
  }
</style>
