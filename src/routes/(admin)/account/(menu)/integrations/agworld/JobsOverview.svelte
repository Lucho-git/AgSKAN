<script lang="ts">
  // Every job in the field, one at a time on one map, in the order it was
  // done. Arrows or the strip of pictures along the bottom move between
  // them; beside the map, AgSKAN's trails against what Agworld holds.
  import { createEventDispatcher } from "svelte"
  import Icon from "@iconify/svelte"
  import type { OverviewItem, Sides } from "$lib/agworld/overview"
  import { buildClock } from "$lib/agworld/replay"
  import ReplayMap from "./ReplayMap.svelte"

  /** The jobs, oldest first. */
  export let items: OverviewItem[] = []
  /** The job on show. */
  export let current: string | null = null
  export let field: { id: string; name: string; boundary: any }
  /** The job on show against Agworld. Null while there is nothing to set it against. */
  export let sides: Sides | null = null
  /** Why Agworld's side is empty, when it is: "Reading Agworld…" and the like. */
  export let agworldNote = ""

  const dispatch = createEventDispatcher<{ show: string; report: string }>()
  const RATES = [1, 2, 4, 8, 16, 32, 64, 128]

  $: at = Math.max(
    0,
    items.findIndex((x) => x.id === current),
  )
  $: item = items[at] ?? null
  const go = (to: number) => {
    const next = items[(to + items.length) % items.length]
    if (next && next.id !== item?.id) dispatch("show", next.id)
  }

  // The map shows the one job: its trails, and its machines when played.
  let map: ReplayMap
  $: mapFields = [field]
  let replaying = false
  let playing = false
  let ended = false
  let rate = 1
  let real = 0
  let shownId = ""
  $: if ((item?.id ?? "") !== shownId) {
    shownId = item?.id ?? ""
    replaying = false
    playing = false
    ended = false
    real = 0
  }
  $: clock = item ? buildClock(item.passes, () => shownId) : null
  $: look = new Map(
    (item?.passes ?? []).map((p, i) => [
      p.id,
      { colour: item?.colours[i] ?? "#f7db5c", tag: "" },
    ]),
  )
  function toggle() {
    if (!clock) return
    if (playing) {
      playing = false
      return
    }
    if (!replaying) {
      replaying = true
      // About half a minute, however long the job took.
      rate =
        RATES.find((r) => clock!.seconds / r <= 30) ?? RATES[RATES.length - 1]
    }
    if (ended) map?.seek(0)
    ended = false
    playing = true
  }
  function whole() {
    replaying = false
    playing = false
    ended = false
    real = 0
  }
  const hm = (t: number) =>
    new Date(t).toLocaleTimeString("en-AU", {
      hour: "numeric",
      minute: "2-digit",
    })

  function key(e: KeyboardEvent) {
    const el = e.target as HTMLElement | null
    if (el && /^(SELECT|INPUT|TEXTAREA)$/.test(el.tagName)) return
    if (e.key === "ArrowLeft") go(at - 1)
    else if (e.key === "ArrowRight") go(at + 1)
  }

  /** Keep the picture of the job on show in view along the strip. */
  function inView(node: HTMLElement, on: boolean) {
    const see = (v: boolean) => {
      if (v) node.scrollIntoView({ block: "nearest", inline: "center" })
    }
    see(on)
    return { update: see }
  }

  const TONE: Record<string, string> = {
    same: "Agrees",
    differs: "Differs",
    adds: "AgSKAN adds",
  }
</script>

<svelte:window on:keydown={key} />

{#if !item}
  <p class="ov-none">No jobs to show.</p>
{:else}
  <div class="ov">
    <div class="ov-stage">
      <ReplayMap
        bind:this={map}
        fields={mapFields}
        selectedId={field.id}
        {clock}
        {look}
        {replaying}
        {playing}
        {rate}
        on:tick={(e) => (real = e.detail.real)}
        on:done={() => {
          playing = false
          ended = true
        }}
      >
        <div class="ov-badge">
          <span class="ov-work" style="background:{item.colour}">
            {item.work}
          </span>
          <span class="ov-date">
            {item.when}{#if replaying && real}<em>{hm(real)}</em>{/if}
          </span>
        </div>
        {#if items.length > 1}
          <button
            class="ov-arrow prev"
            on:click={() => go(at - 1)}
            aria-label="The job before"
          >
            ‹
          </button>
          <button
            class="ov-arrow next"
            on:click={() => go(at + 1)}
            aria-label="The job after"
          >
            ›
          </button>
        {/if}
        <div class="ov-foot">
          <button
            class="ov-play"
            on:click={toggle}
            disabled={!clock}
            aria-label={playing ? "Pause" : "Play this job back"}
          >
            <Icon
              icon={playing ? "solar:pause-bold" : "solar:play-bold"}
              width="16"
              height="16"
            />
          </button>
          {#if replaying}
            <button class="ov-pill" on:click={whole}>Show it all</button>
          {/if}
          <span class="ov-count">{at + 1} of {items.length}</span>
        </div>
      </ReplayMap>
    </div>

    <div class="ov-strip" role="tablist" aria-label="Jobs, oldest first">
      {#each items as it, n (it.id)}
        <button
          class="ov-thumb"
          class:on={it.id === item.id}
          role="tab"
          aria-selected={it.id === item.id}
          aria-label="{it.work}, {it.when}"
          use:inView={it.id === item.id}
          on:click={() => go(n)}
        >
          <span class="ov-pic">
            {#if it.sketch}
              <svg
                viewBox="0 0 {it.sketch.size} {it.sketch.size}"
                aria-hidden="true"
              >
                <clipPath id="ov-clip-{n}">
                  <path d={it.sketch.field} clip-rule="evenodd" />
                </clipPath>
                <path
                  class="ov-field"
                  d={it.sketch.field}
                  fill-rule="evenodd"
                />
                <g clip-path="url(#ov-clip-{n})">
                  {#each it.sketch.trails as t}
                    <path
                      class="ov-trail"
                      d={t.d}
                      stroke={it.colours[t.index] ?? it.colour}
                      stroke-width={t.width}
                    />
                  {/each}
                </g>
                <path class="ov-edge" d={it.sketch.field} />
              </svg>
            {/if}
            <span class="ov-tag" style="background:{it.colour}">{it.work}</span>
          </span>
          <span class="ov-day">{it.day}</span>
        </button>
      {/each}
    </div>

    <div class="ov-side">
      <div class="ov-row ov-heads">
        <span></span>
        <b>AgSKAN</b>
        <b class="theirs">
          Agworld{#if sides?.source}<small>{sides.source}</small>{/if}
        </b>
      </div>
      {#if sides}
        {#each sides.rows as r (r.id)}
          <div class="ov-row" class:differs={r.tone === "differs"}>
            <span class="ov-k">{r.label}</span>
            <span class="ov-v">{r.agskan}</span>
            <span class="ov-v theirs" class:none={r.agworld === "–"}>
              {r.agworld}
            </span>
            {#if r.tone}
              <span class="ov-tone {r.tone}">
                {TONE[r.tone]}{r.note ? `: ${r.note}` : ""}
              </span>
            {/if}
          </div>
        {/each}
      {/if}
      {#if agworldNote}
        <p class="ov-note">{agworldNote}</p>
      {/if}
      <button class="ov-rep" on:click={() => dispatch("report", item.id)}>
        Full report ›
      </button>
    </div>
  </div>
{/if}

<style>
  .ov-none {
    font-size: 13px;
    opacity: 0.6;
  }
  .ov {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 360px;
    grid-template-areas:
      "stage side"
      "strip strip";
    gap: 12px;
  }
  .ov-stage {
    position: relative;
    grid-area: stage;
    height: min(58vh, 560px);
    min-height: 300px;
  }

  /* On the map. */
  .ov-badge {
    position: absolute;
    top: 10px;
    left: 10px;
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: calc(100% - 64px);
    pointer-events: none;
  }
  .ov-work {
    flex: none;
    padding: 5px 14px;
    border-radius: 999px;
    font-size: 16px;
    font-weight: 700;
    color: #fff;
    text-shadow: 0 1px 2px rgb(0 0 0 / 0.45);
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.4);
  }
  .ov-date {
    min-width: 0;
    padding: 5px 11px;
    overflow: hidden;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: #fff;
    background: rgb(15 23 20 / 0.8);
  }
  .ov-date em {
    margin-left: 8px;
    font-style: normal;
    opacity: 0.75;
  }
  .ov-arrow {
    position: absolute;
    top: 50%;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    margin-top: -20px;
    border-radius: 999px;
    padding-bottom: 4px;
    font-size: 28px;
    font-weight: 600;
    line-height: 1;
    color: #111827;
    background: rgb(255 255 255 / 0.92);
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.4);
  }
  .ov-arrow.prev {
    left: 10px;
  }
  .ov-arrow.next {
    right: 10px;
  }
  .ov-foot {
    position: absolute;
    right: 10px;
    bottom: 10px;
    left: 10px;
    display: flex;
    align-items: center;
    gap: 8px;
    pointer-events: none;
  }
  .ov-foot > * {
    pointer-events: auto;
  }
  .ov-play {
    display: grid;
    flex: none;
    place-items: center;
    width: 38px;
    height: 38px;
    border-radius: 999px;
    color: #111827;
    background: #f7db5c;
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.4);
  }
  .ov-pill,
  .ov-count {
    padding: 4px 11px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    color: #fff;
    background: rgb(15 23 20 / 0.8);
  }
  .ov-count {
    margin-left: auto;
  }

  /* The strip of pictures. */
  .ov-strip {
    display: flex;
    grid-area: strip;
    gap: 8px;
    padding-bottom: 4px;
    overflow-x: auto;
  }
  .ov-thumb {
    flex: none;
    width: 104px;
    padding: 3px 3px 4px;
    border: 2px solid transparent;
    border-radius: 10px;
    opacity: 0.7;
  }
  .ov-thumb:hover {
    opacity: 1;
  }
  .ov-thumb.on {
    border-color: #f7db5c;
    opacity: 1;
  }
  .ov-pic {
    position: relative;
    display: block;
    aspect-ratio: 1.3;
    border-radius: 7px;
    background: #111827;
    overflow: hidden;
  }
  .ov-pic svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .ov-field {
    fill: #3f3f46;
  }
  .ov-trail {
    fill: none;
    stroke-opacity: 0.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .ov-edge {
    fill: none;
    stroke: rgb(255 255 255 / 0.55);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }
  .ov-tag {
    position: absolute;
    top: 4px;
    left: 4px;
    max-width: calc(100% - 8px);
    padding: 1px 6px;
    overflow: hidden;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 700;
    line-height: 1.5;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: #fff;
    text-shadow: 0 1px 1px rgb(0 0 0 / 0.45);
  }
  .ov-day {
    display: block;
    margin-top: 3px;
    font-size: 11px;
    font-weight: 600;
    text-align: center;
  }

  /* AgSKAN beside Agworld. */
  .ov-side {
    display: flex;
    grid-area: side;
    flex-direction: column;
    min-width: 0;
  }
  .ov-row {
    display: grid;
    grid-template-columns: 78px minmax(0, 1fr) minmax(0, 1fr);
    gap: 2px 10px;
    padding: 7px 0;
    border-top: 1px solid oklch(var(--b3));
    font-size: 13px;
    line-height: 1.35;
  }
  .ov-heads {
    padding-top: 0;
    border-top: 0;
    font-size: 14px;
  }
  .ov-heads b.theirs {
    color: #22c55e;
  }
  .ov-heads small {
    margin-left: 6px;
    font-size: 11px;
    font-weight: 600;
    opacity: 0.75;
  }
  .ov-k {
    font-size: 12px;
    opacity: 0.55;
  }
  .ov-v {
    min-width: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .ov-v.none {
    font-weight: 400;
    opacity: 0.4;
  }
  .ov-tone {
    grid-column: 2 / -1;
    font-size: 11px;
    font-weight: 600;
    opacity: 0.6;
  }
  .ov-tone.same {
    color: #22c55e;
    opacity: 1;
  }
  .ov-tone.differs {
    color: #fbbf24;
    opacity: 1;
  }
  .ov-note {
    padding: 8px 0;
    border-top: 1px solid oklch(var(--b3));
    font-size: 12px;
    opacity: 0.65;
  }
  .ov-rep {
    align-self: flex-start;
    margin-top: auto;
    padding: 6px 13px;
    border: 1px solid oklch(var(--b3));
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
  }
  .ov-rep:hover {
    background: oklch(var(--b3) / 0.6);
  }

  /* Narrow: the map, the strip under it, then the two sides. */
  @media (max-width: 820px) {
    .ov {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas:
        "stage"
        "strip"
        "side";
      gap: 8px;
    }
    .ov-stage {
      height: 46vh;
      min-height: 260px;
    }
    .ov-work {
      font-size: 14px;
    }
    .ov-thumb {
      width: 84px;
    }
    .ov-rep {
      margin-top: 10px;
    }
  }
</style>
