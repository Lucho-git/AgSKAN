<script lang="ts">
  // Every job in the field, one at a time on one picture of the paddock, in
  // the order it was done. Arrows or the strip of pictures along the bottom
  // move between them; beside it, AgSKAN's trails against what Agworld holds.
  import { createEventDispatcher, tick } from "svelte"
  import Icon from "@iconify/svelte"
  import { money, num, qty } from "$lib/agworld/format"
  import type { OverviewItem, Sides } from "$lib/agworld/overview"
  import { who } from "$lib/agworld/passes"
  import { buildClock } from "$lib/agworld/replay"
  import { inputAmount, type InputRow } from "$lib/agworld/workReport"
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
  export let field: {
    id: string
    name: string
    boundary: any
    areaHa?: number | null
  }
  /** The job on show against Agworld. Null while there is nothing to set it against. */
  export let sides: Sides | null = null
  /** Why Agworld's side is empty, when it is: "Reading Agworld…" and the like. */
  export let agworldNote = ""
  /** What Agworld calls the job on show, and which of its records that is. */
  export let title: { text: string; kind: string } | null = null
  /** The crop in the paddock for the season of the job on show. */
  export let crop: { name: string; year: number; colour: string } | null = null
  /** Every input Agworld holds for the job on show. Null when none are read. */
  export let inputs: InputRow[] | null = null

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

  // With the satellite picture in the paddock, or the paddock as a plain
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

  // The picture sits on the window like a drawing in a report, so the map
  // is painted in the window's own colours, whatever the theme.
  let stage: HTMLElement | null = null
  let tones: { ground: string; fill: string; line: string } | null = null
  function readTones(el: HTMLElement) {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) return null
    const rgb = (css: string) => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = css
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
      return a ? [r, g, b] : null
    }
    // The nearest thing behind the picture that has a colour of its own.
    let ground: number[] | null = null
    for (let n: HTMLElement | null = el; n && !ground; n = n.parentElement)
      ground = rgb(getComputedStyle(n).backgroundColor)
    const ink = rgb(getComputedStyle(el).color)
    if (!ground || !ink) return null
    const mix = (share: number) =>
      `rgb(${ground!.map((c, i) => Math.round(c + (ink[i] - c) * share)).join(",")})`
    return { ground: mix(0), fill: mix(0.13), line: mix(0.85) }
  }
  $: if (stage && !tones) tones = readTones(stage)

  // The map shows the one job: its trails, and its machines when played.
  let map: ReplayMap
  $: mapFields = [field]
  let stageWide = 800
  // Room for the arrows at the sides.
  const ROOMY = { top: 14, right: 76, bottom: 14, left: 76 }
  const TIGHT = { top: 8, right: 48, bottom: 8, left: 48 }
  $: tight = stageWide < 560
  $: pad = tight ? TIGHT : ROOMY
  // As many machines as fit on one line; the rest are counted.
  $: crewShown = Math.max(1, Math.min(6, Math.floor((stageWide - 90) / 124)))
  let replaying = false
  let playing = false
  let rate = 1
  /** Where the replay is: along its clock, and the real moment that is. */
  let cursor = 0
  let real = 0
  let shownId = ""
  $: if ((item?.id ?? "") !== shownId) {
    shownId = item?.id ?? ""
    whole()
  }
  $: clock = item ? buildClock(item.passes, () => shownId) : null
  const first = (name: string) => name.trim().split(/\s+/)[0] ?? ""
  $: look = new Map(
    (item?.passes ?? []).map((p, i) => [
      p.id,
      { colour: item?.colours[i] ?? "#f7db5c", tag: first(who(p)) },
    ]),
  )
  /** The machines that did the job, each with whoever drove it. */
  $: crew = [
    ...(item?.report.crew ?? []),
    // Chaser bins and trucks that carted alongside.
    ...(item?.report.support ?? []),
  ].map((c) => {
    const machine = machineFor(c.art)
    return {
      id: c.id,
      name: first(c.name),
      type: machine.type,
      machine: machine.label,
      colour: drawColour(c.colour),
    }
  })

  /** About half a minute, however long the job took. */
  const fitRate = () =>
    RATES.find((r) => (clock?.seconds ?? 0) / r <= 30) ??
    RATES[RATES.length - 1]
  async function toggle() {
    if (!clock) return
    if (playing) {
      playing = false
      return
    }
    if (!replaying) {
      replaying = true
      rate = fitRate()
      cursor = 0
      await tick()
    }
    if (cursor >= clock.total - 1) map?.seek(0)
    playing = true
  }
  /** Back to the whole job, as it stood when it was finished. */
  function whole() {
    replaying = false
    playing = false
    scrubbing = false
    cursor = 0
    real = 0
  }
  function onTick(e: CustomEvent<any>) {
    cursor = e.detail.cursor
    real = e.detail.real
  }

  // The bar follows the replay, except while it is being dragged. With the
  // whole job on show it sits at the end.
  let slide = 1000
  let scrubbing = false
  let resume = false
  $: if (!scrubbing)
    slide =
      clock && replaying ? Math.round((cursor / clock.total) * 1000) : 1000
  function grab() {
    if (!clock || scrubbing) return
    scrubbing = true
    resume = playing
    playing = false
  }
  function scrub(e: Event) {
    if (!clock) return
    slide = Number((e.currentTarget as HTMLInputElement).value)
    if (!replaying) {
      replaying = true
      rate = fitRate()
    }
    map?.seek((slide / 1000) * clock.total)
  }
  function release() {
    if (!scrubbing) return
    scrubbing = false
    if (resume) playing = true
    resume = false
  }

  const hm = (t: number) =>
    new Date(t).toLocaleTimeString("en-AU", {
      hour: "numeric",
      minute: "2-digit",
    })
  const day = (t: number) =>
    new Date(t).toLocaleDateString("en-AU", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    })
  $: oneDay =
    !!item &&
    new Date(item.report.start).toDateString() ===
      new Date(item.report.end).toDateString()
  // The date and the time: the whole job's, or the moment being played.
  $: moment = replaying && real > 0
  $: dateText = !item
    ? ""
    : moment
      ? day(real)
      : oneDay
        ? day(item.report.start)
        : item.when
  $: timeText = !item
    ? ""
    : moment
      ? hm(real)
      : oneDay
        ? `${hm(item.report.start)} – ${hm(item.report.end)}`
        : ""

  // The weather: a picture and the temperature up top, the hours on a tap.
  // The weather, between the date and the time: how warm it was from the
  // start of the job to the end, under the worst sky of the day (so rain
  // shows). While the job plays, it is the hour being played.
  const deg = (t: number | null) => (t === null ? "" : `${Math.round(t)}°`)
  $: sky = item?.report.weather ?? null
  $: skyHours = item?.report.hours ?? []
  $: nowHour = !moment
    ? null
    : (skyHours.find((h) => real >= h.t && real < h.t + 3_600_000) ??
      skyHours.reduce<(typeof skyHours)[number] | null>(
        (best, h) =>
          !best || Math.abs(h.t - real) < Math.abs(best.t - real) ? h : best,
        null,
      ))
  $: wx = nowHour
    ? { code: nowHour.code, text: deg(nowHour.temp) }
    : !sky
      ? null
      : (() => {
          const from = deg(skyHours[0]?.temp ?? sky.tempMin)
          const to = deg(skyHours[skyHours.length - 1]?.temp ?? sky.tempMax)
          return {
            code: sky.code,
            text: !from || !to || from === to ? to || from : `${from} → ${to}`,
          }
        })()
  // The AgSKAN operation the trails were recorded under: often the only
  // word on what a job with no Agworld record was.
  $: operation = (item?.report.operations ?? []).filter(Boolean).join(", ")

  // The inputs in full, on a tap.
  let inputsOpen = false
  let inputsEl: HTMLElement | null = null
  $: coveredHa = item?.report.ground?.coveredHa ?? null
  $: inputsCost = (inputs ?? []).reduce((n, l) => n + (l.cost ?? 0), 0)
  /** One input's small print: what it is, its rate, and how much went on. */
  function inputFine(l: InputRow, ha: number | null) {
    const onGround = inputAmount(l.rate, ha)
    return [
      l.kind === "seeding" ? "Seed" : "Product",
      qty(l.rate, 3),
      `Agworld's total ${qty(l.total, 1)}`,
      onGround ? `${onGround} on the ${num(ha, 1)} ha covered` : "",
    ]
      .filter(Boolean)
      .join(" · ")
  }
  async function showInputs() {
    inputsOpen = !inputsOpen
    if (!inputsOpen) return
    await tick()
    inputsEl?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }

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
    <div
      class="ov-stage"
      class:tight
      bind:this={stage}
      bind:clientWidth={stageWide}
    >
      <!-- What it is: the paddock, the work, who did it, the weather. -->
      <div class="ov-head">
        <div class="ov-place">
          <b>{field.name}</b>
          <!-- One line, always: the season's crop, then the paddock's size. -->
          <p class="ov-grow">
            {#if crop}
              <span
                class="ov-crop"
                style="background:{crop.colour}"
                title="{crop.name}: {crop.year} season, from Agworld"
              >
                {crop.name}
              </span>
              <span>{crop.year}</span>
            {/if}
            {#if field.areaHa}<span>{num(field.areaHa, 0)} ha</span>{/if}
            {#if !crop && !field.areaHa}&nbsp;{/if}
          </p>
        </div>
        <div class="ov-what">
          <span class="ov-work" style="background:{item.colour}">
            {item.work}
          </span>
          <!-- Always there, so the picture keeps its place without one. -->
          <p class="ov-title">
            <span>
              {#if operation}<small>AgSKAN operation</small>{/if}
              <b>{operation || "\u00a0"}</b>
            </span>
            <span>
              {#if title}<small class="theirs">{title.kind}</small>{/if}
              <b>{title?.text ?? "\u00a0"}</b>
            </span>
          </p>
        </div>
        <div class="ov-crew">
          {#if crew.length}
            {#each crew.slice(0, crewShown) as c (c.id)}
              <span class="ov-rig" title={c.machine}>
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
              </span>
            {/each}
            {#if crew.length > crewShown}
              <span class="ov-rig more">+{crew.length - crewShown}</span>
            {/if}
          {/if}
        </div>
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
          {tones}
          alone
          strong
          on:tick={onTick}
          on:done={() => (playing = false)}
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
        </ReplayMap>
      </div>

      <!-- When: the date and the time, and a bar to play the job along. -->
      <div class="ov-foot">
        <div class="ov-when" class:live={moment}>
          <b>{dateText}</b>
          <span class="ov-rest">
            {#if wx}
              <button
                class="ov-wx"
                on:click={() => showHours(true)}
                title="{wmoDesc(wx.code ?? -1)}: the weather hour by hour"
                aria-label="The weather hour by hour"
              >
                <span class="ov-wxico">{@html forecastIcon(wx.code)}</span>
                {#if wx.text}<b>{wx.text}</b>{/if}
              </button>
            {/if}
            <span class="ov-time">{timeText || "\u00a0"}</span>
          </span>
        </div>
        <div class="ov-bar">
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
          <input
            class="ov-range"
            type="range"
            min="0"
            max="1000"
            value={slide}
            disabled={!clock}
            on:pointerdown={grab}
            on:input={scrub}
            on:change={release}
            on:pointerup={release}
            on:pointercancel={release}
            aria-label="Drag to move through the job"
          />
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
        </div>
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
          {#if r.id === "inputs" && inputs?.length}
            <button
              class="ov-row ov-tap"
              aria-expanded={inputsOpen}
              on:click={showInputs}
            >
              <span class="ov-k">{r.label}</span>
              <span class="ov-v">{r.agskan}</span>
              <span class="ov-v theirs">{r.agworld}</span>
              <span class="ov-more">
                {inputsOpen
                  ? "Hide the inputs ‹"
                  : `All ${inputs.length} inputs ›`}
              </span>
            </button>
            {#if inputsOpen}
              <div class="ov-inputs" bind:this={inputsEl}>
                {#each inputs as l (l.key)}
                  <div class="ov-input">
                    <b>{l.name}</b>
                    <span class="ov-cost">{l.cost ? money(l.cost) : ""}</span>
                    <span class="ov-fine">{inputFine(l, coveredHa)}</span>
                  </div>
                {/each}
                {#if inputsCost && inputs.length > 1}
                  <div class="ov-input ov-sum">
                    <b>All inputs</b>
                    <span class="ov-cost">{money(inputsCost)}</span>
                  </div>
                {/if}
              </div>
            {/if}
          {:else if r.id === "weather"}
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
                  <WeatherHours hours={item.report.hours} rows />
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
    gap: 14px 18px;
    min-height: 0;
  }
  /* The picture: a framed drawing on the window, what it is above the
     paddock and when under it. */
  .ov-stage {
    display: flex;
    grid-area: stage;
    flex-direction: column;
    min-height: 0;
    border: 1px solid oklch(var(--b3));
    border-radius: 14px;
    overflow: hidden;
  }
  .ov-head {
    display: grid;
    flex: none;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    grid-template-areas:
      "place what ."
      "crew crew crew";
    align-items: start;
    gap: 12px 16px;
    padding: 16px 20px 12px;
    border-bottom: 1px solid oklch(var(--b3));
    background: oklch(var(--b3) / 0.2);
  }
  .ov-stage.tight .ov-head {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas:
      "place"
      "what"
      "crew";
  }
  .ov-place {
    display: flex;
    grid-area: place;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .ov-place b {
    overflow: hidden;
    font-size: 20px;
    font-weight: 800;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ov-grow {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    min-height: 24px;
    font-size: 13px;
    white-space: nowrap;
  }
  .ov-grow span {
    opacity: 0.6;
  }
  /* The crop, in its own colour as on the timeline: dark text on a light tag. */
  .ov-grow .ov-crop {
    min-width: 0;
    padding: 2px 10px;
    overflow: hidden;
    border-radius: 999px;
    font-weight: 700;
    color: #15261c;
    text-overflow: ellipsis;
    opacity: 1;
  }
  .ov-what {
    display: flex;
    grid-area: what;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    min-width: 0;
    text-align: center;
  }
  .ov-work {
    padding: 6px 24px;
    border-radius: 999px;
    font-size: 22px;
    font-weight: 800;
    line-height: 1.2;
    color: #fff;
    text-shadow: 0 1px 2px rgb(0 0 0 / 0.45);
  }
  /* Two lines, always: what AgSKAN filed the trails under, and what
     Agworld calls the job. */
  .ov-title {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-width: 100%;
    line-height: 1.3;
  }
  .ov-title span {
    display: flex;
    align-items: baseline;
    justify-content: center;
    gap: 8px;
    min-width: 0;
  }
  .ov-title b {
    min-width: 0;
    overflow: hidden;
    font-size: 16px;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ov-title small {
    flex: none;
    font-size: 11px;
    font-weight: 600;
    opacity: 0.6;
  }
  .ov-title small.theirs {
    color: #22c55e;
    opacity: 1;
  }
  .ov-wx {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0 13px 0 5px;
    border: 1px solid oklch(var(--b3));
    border-radius: 999px;
    font-size: 18px;
    font-variant-numeric: tabular-nums;
  }
  .ov-wx:hover {
    background: oklch(var(--b3) / 0.5);
  }
  .ov-wxico {
    display: inline-flex;
  }
  .ov-wxico :global(svg) {
    width: 32px;
    height: 32px;
  }
  /* A machine and whoever drove it, as the map viewer tags them. */
  .ov-crew {
    display: flex;
    grid-area: crew;
    justify-content: center;
    gap: 10px;
    height: 36px;
    overflow: hidden;
  }
  .ov-rig {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 2px 13px 2px 4px;
    border-radius: 999px;
    font-family: var(--lp-mono, ui-monospace, monospace);
    font-size: 13px;
    letter-spacing: 0.05em;
    color: #f4f1e6;
    background: #15261c;
  }
  .ov-rig.more {
    padding: 9px 12px;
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
  .ov-map {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  /* The map fills this section and no more, however short it is. */
  .ov-map > :global(div) {
    min-height: 0;
  }

  /* On the map: only the way to the next job. */
  .ov-arrow {
    position: absolute;
    top: 50%;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    margin-top: -22px;
    padding-bottom: 4px;
    border: 1px solid oklch(var(--b3));
    border-radius: 999px;
    font-size: 30px;
    font-weight: 600;
    line-height: 1;
    background: oklch(var(--b2));
  }
  .ov-arrow:hover {
    background: oklch(var(--b3));
  }
  .ov-arrow.prev {
    left: 14px;
  }
  .ov-arrow.next {
    right: 14px;
  }

  /* When, and the bar. */
  .ov-foot {
    flex: none;
    border-top: 1px solid oklch(var(--b3));
    background: oklch(var(--b3) / 0.2);
  }
  .ov-when {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
    min-height: 46px;
    padding: 12px 16px 0;
    font-size: 22px;
    line-height: 1.2;
    white-space: nowrap;
  }
  .ov-stage.tight .ov-when {
    flex-direction: column;
    gap: 4px;
  }
  /* The weather and the time share a line on a phone: both a size down. */
  .ov-stage.tight .ov-rest {
    gap: 8px;
    font-size: 15px;
  }
  .ov-stage.tight .ov-wx {
    padding-right: 9px;
    font-size: 14px;
  }
  .ov-stage.tight .ov-wxico :global(svg) {
    width: 26px;
    height: 26px;
  }
  .ov-when > b {
    font-weight: 800;
  }
  .ov-rest {
    display: inline-flex;
    align-items: center;
    gap: 14px;
    min-height: 34px;
  }
  .ov-time {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    opacity: 0.8;
  }
  .ov-when.live .ov-time {
    color: #f7db5c;
    opacity: 1;
  }
  .ov-bar {
    display: flex;
    flex: none;
    align-items: center;
    gap: 14px;
    padding: 10px 18px 16px;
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
  }
  .ov-range {
    flex: 1;
    min-width: 0;
    height: 22px;
    accent-color: #f7db5c;
    cursor: pointer;
  }
  .ov-base {
    display: inline-flex;
    flex: none;
    padding: 2px;
    border: 1px solid oklch(var(--b3));
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
  }
  .ov-base button {
    padding: 3px 10px;
    border-radius: 999px;
    opacity: 0.65;
  }
  .ov-base button.on {
    background: oklch(var(--b3));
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
    border: 1px solid oklch(var(--b3));
    border-radius: 7px;
    overflow: hidden;
  }
  .ov-pic svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .ov-field {
    fill: currentColor;
    fill-opacity: 0.13;
  }
  .ov-trail {
    fill: none;
    stroke-opacity: 0.85;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .ov-edge {
    fill: none;
    stroke: currentColor;
    stroke-opacity: 0.8;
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
    padding-right: 6px;
    overflow: hidden auto;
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
    padding: 2px 0 10px;
  }
  .ov-inputs {
    flex: none;
    padding-bottom: 8px;
  }
  .ov-input {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 1px 10px;
    padding: 7px 0;
    border-top: 1px solid oklch(var(--b3) / 0.6);
    font-size: 13px;
    line-height: 1.35;
  }
  .ov-input b {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .ov-cost {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .ov-fine {
    grid-column: 1 / -1;
    font-size: 12px;
    opacity: 0.65;
  }
  .ov-sum {
    border-top-color: oklch(var(--b3));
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
      height: 78vh;
      min-height: 540px;
    }
    .ov-head {
      gap: 8px 12px;
      padding: 12px 14px 10px;
    }
    .ov-place b {
      font-size: 17px;
    }
    .ov-work {
      padding: 4px 18px;
      font-size: 18px;
    }
    .ov-title b {
      font-size: 14px;
    }
    .ov-wx {
      font-size: 15px;
    }
    .ov-wxico :global(svg) {
      width: 30px;
      height: 30px;
    }
    .ov-rig {
      font-size: 12px;
    }
    .ov-when {
      font-size: 18px;
    }
    .ov-bar {
      gap: 10px;
      padding: 8px 12px 12px;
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
