<script lang="ts">
  // Every job in the field, one at a time on one picture of the paddock, in
  // the order it was done. Arrows or the strip of pictures along the bottom
  // move between them; beside it, AgSKAN's trails against what Agworld holds.
  import { createEventDispatcher, tick } from "svelte"
  import Icon from "@iconify/svelte"
  import type { OverviewItem, Sides } from "$lib/agworld/overview"
  import { who } from "$lib/agworld/passes"
  import { buildClock } from "$lib/agworld/replay"
  import { machineFor } from "$lib/components/mapnext/machines"
  import { drawColour } from "$lib/components/mapnext/palette"
  import { forecastIcon, wmoDesc } from "$lib/utils/weather"
  import vehicles from "$lib/vehicles"
  import ReplayMap from "./ReplayMap.svelte"
  import WeatherHours from "./WeatherHours.svelte"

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

  // With the satellite picture under the paddock, or the paddock as a plain
  // shape. Remembered on this device.
  const BASE_KEY = "agworld.overview.base"
  let base: "satellite" | "plain" = "satellite"
  try {
    if (localStorage.getItem(BASE_KEY) === "plain") base = "plain"
  } catch {
    // Private windows: the choice just isn't kept.
  }
  function setBase(to: "satellite" | "plain") {
    base = to
    try {
      localStorage.setItem(BASE_KEY, to)
    } catch {
      // As above.
    }
  }

  // The map shows the one job: its trails, and its machines when played.
  let map: ReplayMap
  $: mapFields = [field]
  let stageWide = 800
  // Room for the arrows at the sides and the buttons along the bottom.
  const ROOMY = { top: 18, right: 72, bottom: 68, left: 72 }
  const TIGHT = { top: 12, right: 46, bottom: 60, left: 46 }
  $: pad = stageWide < 560 ? TIGHT : ROOMY
  let replaying = false
  let playing = false
  let ended = false
  let rate = 1
  let real = 0
  /** Who is moving right now, and how fast: machine and driver → km/h. */
  let live = new Map<string, number>()
  let shownId = ""
  $: if ((item?.id ?? "") !== shownId) {
    shownId = item?.id ?? ""
    whole()
  }
  $: clock = item ? buildClock(item.passes, () => shownId) : null
  const first = (name: string) => name.trim().split(/\s+/)[0] ?? ""
  const crewKey = (p: OverviewItem["passes"][number]) =>
    `${p.vehicleId}|${who(p)}`
  $: look = new Map(
    (item?.passes ?? []).map((p, i) => [
      p.id,
      { colour: item?.colours[i] ?? "#f7db5c", tag: first(who(p)) },
    ]),
  )
  $: crewOfPass = new Map((item?.passes ?? []).map((p) => [p.id, crewKey(p)]))
  /** The machines that did the job, each with whoever drove it. */
  $: crew = (item?.report.crew ?? []).map((c) => {
    const machine = machineFor(c.art)
    return {
      id: c.id,
      name: first(c.name),
      type: machine.type,
      machine: machine.label,
      colour: drawColour(c.colour),
      kmh: c.kmh,
    }
  })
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
    live = new Map()
  }
  function onTick(e: CustomEvent<any>) {
    real = e.detail.real
    live = new Map(
      (e.detail.working as Array<{ passId: string; speed: number }>).map(
        (w) => [crewOfPass.get(w.passId) ?? "", w.speed],
      ),
    )
  }
  const hm = (t: number) =>
    new Date(t).toLocaleTimeString("en-AU", {
      hour: "numeric",
      minute: "2-digit",
    })
  $: oneDay =
    !!item &&
    new Date(item.report.start).toDateString() ===
      new Date(item.report.end).toDateString()
  $: times =
    item && oneDay ? `${hm(item.report.start)} – ${hm(item.report.end)}` : ""

  // The weather: a picture and the temperature up top, the hours on a tap.
  $: sky = item?.report.weather ?? null
  $: temp = !sky
    ? ""
    : sky.tempMin === null || sky.tempMax === null
      ? ""
      : Math.round(sky.tempMin) === Math.round(sky.tempMax)
        ? `${Math.round(sky.tempMax)}°`
        : `${Math.round(sky.tempMin)}–${Math.round(sky.tempMax)}°`
  let hoursOpen = false
  let hoursEl: HTMLElement | null = null
  async function showHours(open = !hoursOpen) {
    hoursOpen = open
    if (!open) return
    await tick()
    hoursEl?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }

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
    <div class="ov-stage" bind:clientWidth={stageWide}>
      <div class="ov-head">
        <span class="ov-work" style="background:{item.colour}">
          {item.work}
        </span>
        <div class="ov-whenrow">
          <b class="ov-when">{item.when}</b>
          {#if replaying && real}
            <span class="ov-time live">{hm(real)}</span>
          {:else if times}
            <span class="ov-time">{times}</span>
          {/if}
          {#if sky}
            <button
              class="ov-wx"
              on:click={() => showHours(true)}
              title="{wmoDesc(sky.code ?? -1)}: the weather hour by hour"
              aria-label="The weather hour by hour"
            >
              <span class="ov-wxico">{@html forecastIcon(sky.code)}</span>
              {#if temp}<b>{temp}</b>{/if}
            </button>
          {/if}
        </div>
        {#if crew.length}
          <div class="ov-crew">
            {#each crew as c (c.id)}
              {@const moving = replaying && live.has(c.id)}
              {@const speed = replaying
                ? moving
                  ? live.get(c.id)
                  : null
                : c.kmh === null
                  ? null
                  : Math.round(c.kmh)}
              <span
                class="ov-rig"
                class:idle={replaying && !moving}
                title={c.machine}
              >
                <span class="ov-art">
                  <svelte:component
                    this={vehicles[c.type]}
                    size="30px"
                    bodyColor={c.colour}
                    outlineColor="#ffffff"
                    wheelColor="#15261C"
                    loadColor="#F7DB5C"
                  />
                </span>
                <b>{c.name}</b>
                {#if speed !== null && speed !== undefined}
                  <em>{speed}<small>km/h</small></em>
                {/if}
              </span>
            {/each}
          </div>
        {/if}
      </div>

      <div class="ov-map">
        <ReplayMap
          bind:this={map}
          fields={mapFields}
          selectedId={field.id}
          {clock}
          {look}
          {replaying}
          {playing}
          {rate}
          {base}
          {pad}
          alone
          strong
          on:tick={onTick}
          on:done={() => {
            playing = false
            ended = true
          }}
        >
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
            <span class="ov-base" role="group" aria-label="Background">
              <button
                class:on={base === "satellite"}
                aria-pressed={base === "satellite"}
                on:click={() => setBase("satellite")}
              >
                Satellite
              </button>
              <button
                class:on={base === "plain"}
                aria-pressed={base === "plain"}
                on:click={() => setBase("plain")}
              >
                Plain
              </button>
            </span>
            <span class="ov-count">{at + 1} of {items.length}</span>
          </div>
        </ReplayMap>
      </div>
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
          {#if r.id === "weather"}
            <button
              class="ov-row ov-tap"
              aria-expanded={hoursOpen}
              on:click={() => showHours()}
            >
              <span class="ov-k">{r.label}</span>
              <span class="ov-v">{r.agskan}</span>
              <span class="ov-v theirs" class:none={r.agworld === "–"}>
                {r.agworld}
              </span>
              <span class="ov-more">
                {hoursOpen ? "Hide the hours ‹" : "Hour by hour ›"}
              </span>
            </button>
            {#if hoursOpen}
              <div class="ov-hours" bind:this={hoursEl}>
                {#if item.report.hours.length}
                  <WeatherHours hours={item.report.hours} />
                  <p>
                    Hour, sky, temperature, wind (km/h, the way it blew from),
                    gusts, humidity, Delta T, rain (mm).
                  </p>
                {:else}
                  <p>No weather came back for these hours.</p>
                {/if}
              </div>
            {/if}
          {:else}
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
          {/if}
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
    flex: 1;
    grid-template-rows: minmax(0, 1fr) auto;
    grid-template-columns: minmax(0, 1fr) 400px;
    grid-template-areas:
      "stage side"
      "strip strip";
    gap: 12px;
    min-height: 0;
  }
  /* The picture: what it is up top, the paddock under it, on the map
     viewer's dark ground. */
  .ov-stage {
    display: flex;
    grid-area: stage;
    flex-direction: column;
    min-height: 0;
    border-radius: 12px;
    background: #0b1410;
    overflow: hidden;
  }
  .ov-head {
    display: flex;
    flex: none;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 14px 12px 4px;
    color: #f4f1e6;
  }
  .ov-work {
    padding: 6px 22px;
    border-radius: 999px;
    font-size: 22px;
    font-weight: 800;
    line-height: 1.2;
    color: #fff;
    text-shadow: 0 1px 2px rgb(0 0 0 / 0.45);
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.4);
  }
  .ov-whenrow {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 2px 12px;
    font-size: 22px;
    line-height: 1.2;
  }
  .ov-when {
    font-weight: 800;
  }
  .ov-time {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    opacity: 0.85;
  }
  .ov-time.live {
    color: #f7db5c;
    opacity: 1;
  }
  .ov-wx {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0 10px 0 4px;
    border-radius: 999px;
    font-size: 18px;
    background: rgb(244 241 230 / 0.1);
  }
  .ov-wx:hover {
    background: rgb(244 241 230 / 0.2);
  }
  .ov-wxico {
    display: inline-flex;
  }
  .ov-wxico :global(svg) {
    width: 34px;
    height: 34px;
  }
  /* A machine and whoever drove it, as the map viewer tags them. */
  .ov-crew {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px 8px;
  }
  .ov-rig {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 2px 12px 2px 4px;
    border-radius: 999px;
    font-family: var(--lp-mono, ui-monospace, monospace);
    font-size: 13px;
    letter-spacing: 0.05em;
    color: #f4f1e6;
    background: #15261c;
    box-shadow: 0 0 0 1px rgb(244 241 230 / 0.16);
  }
  .ov-rig.idle {
    opacity: 0.5;
  }
  .ov-art {
    display: grid;
    flex: none;
    place-items: center;
    width: 32px;
    height: 32px;
  }
  .ov-rig b {
    font-weight: 700;
  }
  .ov-rig em {
    padding-left: 7px;
    border-left: 1px solid currentColor;
    font-style: normal;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .ov-rig small {
    margin-left: 2px;
    font-size: 10px;
    font-weight: 600;
    opacity: 0.75;
  }
  .ov-map {
    position: relative;
    flex: 1;
    min-height: 0;
  }

  /* On the map. */
  .ov-arrow {
    position: absolute;
    top: 50%;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    margin-top: -22px;
    padding-bottom: 4px;
    border-radius: 999px;
    font-size: 30px;
    font-weight: 600;
    line-height: 1;
    color: #111827;
    background: rgb(255 255 255 / 0.92);
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.4);
  }
  .ov-arrow.prev {
    left: 12px;
  }
  .ov-arrow.next {
    right: 12px;
  }
  .ov-foot {
    position: absolute;
    right: 12px;
    bottom: 12px;
    left: 12px;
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
    width: 42px;
    height: 42px;
    border-radius: 999px;
    color: #111827;
    background: #f7db5c;
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.4);
  }
  .ov-pill,
  .ov-count,
  .ov-base {
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    color: #f4f1e6;
    background: #15261c;
    box-shadow: 0 0 0 1px rgb(244 241 230 / 0.16);
  }
  .ov-pill,
  .ov-count {
    padding: 5px 12px;
  }
  .ov-base {
    display: inline-flex;
    margin-left: auto;
    padding: 2px;
  }
  .ov-base button {
    padding: 3px 10px;
    border-radius: 999px;
    opacity: 0.7;
  }
  .ov-base button.on {
    color: #15261c;
    background: #f4f1e6;
    opacity: 1;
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
    background: #0b1410;
    overflow: hidden;
  }
  .ov-pic svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .ov-field {
    fill: #2b3a31;
  }
  .ov-trail {
    fill: none;
    stroke-opacity: 0.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .ov-edge {
    fill: none;
    stroke: rgb(255 255 255 / 0.7);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }
  .ov-tag {
    position: absolute;
    top: 4px;
    left: 50%;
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
    transform: translateX(-50%);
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
    min-height: 0;
    padding-right: 4px;
    overflow-y: auto;
  }
  .ov-row {
    display: grid;
    flex: none;
    grid-template-columns: 78px minmax(0, 1fr) minmax(0, 1fr);
    gap: 2px 10px;
    padding: 9px 0;
    border-top: 1px solid oklch(var(--b3));
    font-size: 14px;
    line-height: 1.35;
    text-align: left;
  }
  .ov-heads {
    padding-top: 0;
    border-top: 0;
    font-size: 15px;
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
  .ov-tone,
  .ov-more {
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
  .ov-tap {
    width: 100%;
    cursor: pointer;
  }
  .ov-tap:hover {
    background: oklch(var(--b3) / 0.45);
  }
  .ov-more {
    color: #f7db5c;
    opacity: 1;
  }
  .ov-hours {
    flex: none;
    padding: 4px 0 8px;
  }
  .ov-hours p {
    font-size: 11px;
    opacity: 0.6;
  }
  .ov-note {
    flex: none;
    padding: 8px 0;
    border-top: 1px solid oklch(var(--b3));
    font-size: 12px;
    opacity: 0.65;
  }
  .ov-rep {
    flex: none;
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

  /* Narrow: the picture, the strip under it, then the two sides. */
  @media (max-width: 820px) {
    .ov {
      display: grid;
      grid-template-rows: none;
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas:
        "stage"
        "strip"
        "side";
      gap: 8px;
    }
    .ov-stage {
      height: 64vh;
      min-height: 420px;
    }
    .ov-head {
      gap: 6px;
      padding-top: 10px;
    }
    .ov-work {
      padding: 4px 16px;
      font-size: 18px;
    }
    .ov-whenrow {
      font-size: 17px;
    }
    .ov-wx {
      font-size: 15px;
    }
    .ov-wxico :global(svg) {
      width: 28px;
      height: 28px;
    }
    .ov-rig {
      font-size: 12px;
    }
    .ov-thumb {
      width: 84px;
    }
    .ov-side {
      overflow: visible;
    }
    .ov-rep {
      margin-top: 10px;
    }
  }
</style>
