<script lang="ts">
  /**
   * Weather, over the map. Three sides to it:
   *
   *  - Now: what it is doing, and whether that suits the work in hand. A
   *    verdict a line (spraying, fire danger, frost) with the one thing
   *    holding it back, the job on the map deciding which comes first.
   *  - Forecast: the next day hour by hour, with a bar under it showing
   *    the hours that are good for spraying, then the week.
   *  - Radar: the last two hours of rain radar played on the map itself,
   *    rings round the farm to judge how far off it is, and lightning.
   *
   * It is for the farm's centre, or for where you are standing. Everything
   * it puts on the map comes off again when it is closed.
   */
  import { createEventDispatcher, onDestroy } from "svelte"
  import {
    ArrowUp,
    Cloud,
    CloudDrizzle,
    CloudFog,
    CloudLightning,
    CloudMoon,
    CloudRain,
    CloudSnow,
    CloudSun,
    LoaderCircle,
    Moon,
    Pause,
    Play,
    Sun,
    X,
  } from "lucide-svelte"
  import type { LngLat } from "$lib/components/mapnext/geo"
  import { forecastIcon, wmoDesc } from "$lib/utils/weather"
  import {
    clockAt,
    compass,
    dayAt,
    fireToday,
    focusFor,
    frostAhead,
    loadForecast,
    loadRadar,
    nextRain,
    sampleStrikes,
    sprayAt,
    sprayHours,
    sprayWindow,
    stormAhead,
    whenAt,
    type Forecast,
    type Grade,
    type Radar,
  } from "./weather"
  import {
    STRIKE_AGES,
    clearWeather,
    setRadarFrames,
    setRangeRings,
    setStrikes,
    showRadarFrame,
    type Strike,
  } from "./weatherLayers"

  /** The map itself (mapbox-gl), for the radar's layers. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export let map: any
  /** The middle of the farm, and where this person is (when known). */
  export let farmAt: LngLat | null = null
  export let meAt: LngLat | null = null
  /** The job on the map: it decides what the weather is read for. */
  export let operation = ""
  /** Offer the stand-in lightning, to see how strikes look. */
  export let admin = false

  const dispatch = createEventDispatcher<{
    close: void
    /** Take the map out to the district round this place (the radar). */
    district: LngLat
    /** Put the map back where it was. */
    back: void
  }>()

  // ── What it remembers on this device ──
  const KEPT = "agskan-map-next:weather"
  type Kept = { where?: "farm" | "me" }

  const kept: Kept = (() => {
    try {
      return JSON.parse(localStorage.getItem(KEPT) ?? "{}") as Kept
    } catch {
      return {}
    }
  })()
  const keep = (next: Kept) => {
    try {
      localStorage.setItem(KEPT, JSON.stringify({ ...kept, ...next }))
      Object.assign(kept, next)
    } catch {
      // (A full or private store: it simply isn't remembered.)
    }
  }

  type Tab = "now" | "forecast" | "radar"
  const TABS: { key: Tab; label: string }[] = [
    { key: "now", label: "Now" },
    { key: "forecast", label: "Forecast" },
    { key: "radar", label: "Radar" },
  ]
  // (It always opens on Now: opening on the radar would send the map out
  // to the district before anything had been asked for.)
  let tab: Tab = "now"
  let where: "farm" | "me" = kept.where === "me" ? "me" : "farm"
  // The place it is for. (Only one of the two may be known.)
  $: at = where === "me" && meAt ? meAt : (farmAt ?? meAt)
  // (To the forecast's own precision: walking about doesn't refetch it.)
  $: place = at ? `${at[0].toFixed(2)},${at[1].toFixed(2)}` : ""

  // ── The forecast ──
  let forecast: Forecast | null = null
  let failed = ""
  let asked = ""
  $: if (place && place !== asked) fetchForecast(place)
  async function fetchForecast(key: string) {
    asked = key
    failed = ""
    const [lng, lat] = key.split(",").map(Number)
    try {
      const got = await loadForecast([lng, lat])
      if (asked === key) forecast = got
    } catch (problem) {
      if (asked === key)
        failed = problem instanceof Error ? problem.message : "No forecast"
    }
  }
  // (A card left open keeps itself fresh.)
  const refresh = setInterval(() => {
    if (place) fetchForecast(place)
  }, 600_000)

  $: now = forecast?.now ?? null
  $: offset = forecast?.offset ?? 0
  $: focus = at ? focusFor(operation, at) : "spray"
  $: spray =
    forecast && now
      ? sprayAt(now, forecast.days, forecast.hours[1]?.rain ?? 0)
      : null
  $: goodSpell = forecast ? sprayWindow(forecast) : null
  $: fire = forecast ? fireToday(forecast) : null
  $: frost = forecast ? frostAhead(forecast) : null
  $: rain = forecast ? nextRain(forecast) : null
  $: storm = forecast ? stormAhead(forecast) : null
  // Fire danger is always on the list in harvest; otherwise when it is up.
  $: showFire = !!fire && (focus === "harvest" || fire.peak >= 20)

  type Row = {
    key: string
    name: string
    grade: Grade
    word: string
    why: string
  }
  $: rows = forecast
    ? ([
        spray && {
          key: "spray",
          name: "Spraying",
          grade: spray.grade,
          word: spray.word,
          why:
            spray.grade === "good" && goodSpell?.now
              ? `Until ${clockAt(goodSpell.to, offset)}`
              : spray.grade !== "good" && goodSpell
                ? `Next good ${whenAt(goodSpell.from, offset)}`
                : spray.why,
        },
        showFire &&
          fire && {
            key: "fire",
            name: "Fire danger",
            grade: fire.grade,
            word: `${fire.word} · ${fire.peak}`,
            why:
              fire.peak > fire.now + 2
                ? `Peaks ${whenAt(fire.at, offset)}`
                : "Guide only",
          },
        frost && {
          key: "frost",
          name: "Frost",
          grade: "care" as Grade,
          word: `${Math.round(frost.temp)}°`,
          why: whenAt(frost.t, offset),
        },
      ].filter(Boolean) as Row[])
    : []
  // (In harvest, fire danger is read first.)
  $: ordered =
    focus === "harvest"
      ? [...rows].sort(
          (a, b) => Number(b.key === "fire") - Number(a.key === "fire"),
        )
      : rows

  // ── Hour by hour ──
  $: hours = forecast?.hours.slice(0, 24) ?? []
  $: hourGrades = forecast ? sprayHours(forecast, 24) : []

  /** The picture for a weather code, by day and by night. */
  const pictureOf = (code: number, day: boolean) =>
    code === 0
      ? day
        ? Sun
        : Moon
      : code <= 2
        ? day
          ? CloudSun
          : CloudMoon
        : code === 3
          ? Cloud
          : code <= 48
            ? CloudFog
            : code <= 57
              ? CloudDrizzle
              : code <= 67 || (code >= 80 && code <= 82)
                ? CloudRain
                : code <= 77 || (code >= 85 && code <= 86)
                  ? CloudSnow
                  : code >= 95
                    ? CloudLightning
                    : Cloud

  // ── The radar, on the map ──
  let radar: Radar | null = null
  let radarFailed = ""
  let frame = 0
  let playing = false
  let playTimer: ReturnType<typeof setTimeout> | undefined
  let radarTimer: ReturnType<typeof setInterval> | undefined
  let onMap = false
  let wentOut = false
  let sample = false
  let strikes: Strike[] = []
  let clock = Date.now()

  async function openRadar() {
    onMap = true
    if (at) {
      setRangeRings(map, at)
      // The district round the place: rain is watched coming from afar.
      dispatch("district", at)
      wentOut = true
    }
    await fetchRadar()
    clearInterval(radarTimer)
    // (A new frame is made every ten minutes.)
    radarTimer = setInterval(fetchRadar, 300_000)
  }
  async function fetchRadar() {
    try {
      const got = await loadRadar()
      if (!onMap) return
      if (!got.frames.length) throw new Error("No radar frames just now")
      const wasLast = !radar || frame >= radar.frames.length - 1
      radar = got
      radarFailed = ""
      setRadarFrames(map, got.frames, got)
      if (wasLast) frame = got.frames.length - 1
      frame = Math.min(frame, got.frames.length - 1)
      showRadarFrame(map, frame)
    } catch (problem) {
      radarFailed = problem instanceof Error ? problem.message : "No radar"
    }
  }
  function closeRadar() {
    if (!onMap) return
    onMap = false
    stop()
    clearInterval(radarTimer)
    clearWeather(map)
    if (wentOut) dispatch("back")
    wentOut = false
  }
  $: if (tab === "radar" && !onMap && map) openRadar()
  $: if (tab !== "radar" && onMap) closeRadar()
  // The place changed with the radar up: the rings follow it. (By the
  // place's key, so a machine creeping along doesn't redraw them.)
  function ringsFor(key: string) {
    if (key && at) setRangeRings(map, at)
  }
  $: if (onMap) ringsFor(place)

  function show(index: number) {
    if (!radar) return
    frame = Math.max(0, Math.min(radar.frames.length - 1, index))
    showRadarFrame(map, frame)
  }
  function step() {
    if (!radar || !playing) return
    const last = radar.frames.length - 1
    show(frame >= last ? 0 : frame + 1)
    // (It rests on the newest frame before going round again.)
    playTimer = setTimeout(step, frame === last ? 1600 : 450)
  }
  function play() {
    if (!radar) return
    playing = true
    if (frame >= radar.frames.length - 1) show(0)
    clearTimeout(playTimer)
    playTimer = setTimeout(step, 450)
  }
  function stop() {
    playing = false
    clearTimeout(playTimer)
  }
  $: shown = radar?.frames[frame] ?? null
  $: ago = shown ? Math.round((clock - shown.time * 1000) / 60_000) : 0

  // Lightning. (There is no licensed strike feed yet: only the stand-in.)
  function drawStrikes(on: boolean, key: string, time: number) {
    strikes = on && key && at ? sampleStrikes(at, time) : []
    setStrikes(map, strikes, time)
  }
  $: if (onMap) drawStrikes(sample, place, clock)
  const ticking = setInterval(() => (clock = Date.now()), 30_000)

  function pick(next: Tab) {
    tab = next
  }
  function setWhere(next: "farm" | "me") {
    where = next
    keep({ where: next })
  }

  onDestroy(() => {
    clearInterval(refresh)
    clearInterval(ticking)
    closeRadar()
  })
</script>

<div class="mn-card mn-menu mn-wx" class:slim={tab === "radar"}>
  <div class="head">
    <span class="art pic">
      {#if now}
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html forecastIcon(now.code)}
      {:else}
        <span class="mn-spin"><LoaderCircle size={22} /></span>
      {/if}
    </span>
    <div class="about">
      {#if now}
        <h2>{Math.round(now.temp)}° · {wmoDesc(now.code)}</h2>
      {:else}
        <h2>{failed ? "No forecast" : "Weather"}</h2>
      {/if}
      <p>
        {where === "me" && meAt ? "Where you are" : "Farm centre"}
        {#if failed}· {failed}{/if}
      </p>
    </div>
    {#if farmAt && meAt}
      <div class="where" role="group" aria-label="Weather for">
        <button
          type="button"
          aria-pressed={where === "farm"}
          on:click={() => setWhere("farm")}>Farm</button
        >
        <button
          type="button"
          aria-pressed={where === "me"}
          on:click={() => setWhere("me")}>Me</button
        >
      </div>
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

  <div class="tabs" role="tablist" aria-label="Weather">
    {#each TABS as choice (choice.key)}
      <button
        type="button"
        role="tab"
        aria-selected={tab === choice.key}
        on:click={() => pick(choice.key)}
      >
        {choice.label}
      </button>
    {/each}
  </div>

  {#if tab === "now"}
    {#if now && forecast}
      <!-- ── The four figures that matter ── -->
      <div class="figs">
        <div>
          <strong>
            <i style="transform: rotate({now.windFrom + 180}deg)">
              <ArrowUp size={15} strokeWidth={3} />
            </i>
            {Math.round(now.wind)}
          </strong>
          <span
            >km/h {compass(now.windFrom)} · gusts {Math.round(now.gust)}</span
          >
        </div>
        <div>
          <strong>{now.deltaT.toFixed(1)}</strong>
          <span>Delta T</span>
        </div>
        <div>
          <strong>{Math.round(now.humidity)}%</strong>
          <span>Humidity</span>
        </div>
        <div>
          <strong
            >{forecast.days[0] ? forecast.days[0].rain.toFixed(1) : "0"}</strong
          >
          <span>mm today</span>
        </div>
      </div>

      <!-- ── Does it suit the work? ── -->
      <ul class="verdicts">
        {#each ordered as row (row.key)}
          <li class={row.grade}>
            <i></i>
            <span class="name">{row.name}</span>
            <strong>{row.word}</strong>
            <span class="why">{row.why}</span>
          </li>
        {/each}
      </ul>

      <p class="line">
        {#if rain}
          <b>Rain</b>
          {rain.now ? "now" : whenAt(rain.from, offset)}, about
          {rain.mm < 1 ? "under 1" : Math.round(rain.mm)} mm
        {:else}
          <b>Rain</b> none in the next 2 days
        {/if}
        {#if storm}
          · <b>{storm.sure ? "Storms" : "Storms possible"}</b>
          {whenAt(storm.t, offset)}
        {/if}
      </p>
    {:else if !failed}
      <p class="mn-note">
        <span class="mn-spin"><LoaderCircle size={16} /></span> Getting the forecast…
      </p>
    {:else}
      <button
        type="button"
        class="lp-btn lp-btn-ghost"
        on:click={() => place && fetchForecast(place)}
      >
        Try again
      </button>
    {/if}
  {:else if tab === "forecast"}
    {#if forecast}
      <!-- ── The next day, an hour a column ── -->
      <div class="hours" role="list" aria-label="The next 24 hours">
        {#each hours as hour, i (hour.t)}
          <div role="listitem" class:night={!hour.day}>
            <span class="t">{i === 0 ? "Now" : clockAt(hour.t, offset)}</span>
            <svelte:component this={pictureOf(hour.code, hour.day)} size={19} />
            <b>{Math.round(hour.temp)}°</b>
            <span class="w">
              <i style="transform: rotate({hour.windFrom + 180}deg)">
                <ArrowUp size={11} strokeWidth={3} />
              </i>
              {Math.round(hour.wind)}
            </span>
            <span class="r" class:wet={hour.rain >= 0.2}>
              {hour.rain >= 0.2 ? hour.rain.toFixed(1) : ""}
            </span>
            <em
              class={hourGrades[i]?.grade ?? "care"}
              title="Spraying: {hourGrades[i]?.word ?? ''}"
            ></em>
          </div>
        {/each}
      </div>
      <p class="key">
        <span><i class="good"></i>Good for spraying</span>
        <span><i class="care"></i>With care</span>
        <span><i class="stop"></i>Don't</span>
      </p>

      <!-- ── The week ── -->
      <ul class="days">
        {#each forecast.days as day (day.t)}
          <li>
            <span class="d">{dayAt(day.t + 43_200_000, offset)}</span>
            <svelte:component this={pictureOf(day.code, true)} size={18} />
            <span class="temps">
              <b>{Math.round(day.max)}°</b>
              {Math.round(day.min)}°
            </span>
            <span class="rain" class:wet={day.rain >= 0.5}>
              {day.rain >= 0.5
                ? `${day.rain < 10 ? day.rain.toFixed(1) : Math.round(day.rain)} mm`
                : "Dry"}
              {#if day.chance != null && day.chance >= 20}
                <small>{Math.round(day.chance)}%</small>
              {/if}
            </span>
            <span class="wind">
              {Math.round(day.wind)}
              <small>{compass(day.windFrom)}</small>
            </span>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="mn-note">
        {#if failed}
          {failed}
        {:else}
          <span class="mn-spin"><LoaderCircle size={16} /></span> Getting the forecast…
        {/if}
      </p>
    {/if}
  {:else}
    <!-- ── The radar's controls: the picture is on the map ── -->
    {#if radar && shown}
      <div class="reel">
        <button
          type="button"
          class="play"
          aria-label={playing ? "Pause the radar" : "Play the last two hours"}
          on:click={() => (playing ? stop() : play())}
        >
          {#if playing}
            <Pause size={20} fill="currentColor" />
          {:else}
            <Play size={20} fill="currentColor" />
          {/if}
        </button>
        <input
          class="mn-scrub"
          type="range"
          min="0"
          max={radar.frames.length - 1}
          step="1"
          value={frame}
          aria-label="Radar time"
          style="--done: {(
            (frame / Math.max(1, radar.frames.length - 1)) *
            100
          ).toFixed(1)}%"
          on:input={(e) => {
            stop()
            show(Number(e.currentTarget.value))
          }}
        />
        <span class="at">
          <b>{clockAt(shown.time * 1000, offset, true)}</b>
          <small>{ago <= 1 ? "now" : `${ago} min ago`}</small>
        </span>
      </div>
    {:else}
      <p class="mn-note">
        {#if radarFailed}
          {radarFailed}
        {:else}
          <span class="mn-spin"><LoaderCircle size={16} /></span> Getting the radar…
        {/if}
      </p>
    {/if}
    <div class="legend">
      <span class="rainbar" aria-hidden="true"></span>
      <span>Light</span>
      <span class="end">Heavy rain</span>
    </div>
    {#if strikes.length}
      <div class="legend strikes">
        {#each STRIKE_AGES as age}
          <span><i style="background: {age.colour}"></i>{age.label}</span>
        {/each}
      </div>
    {/if}
    <p class="line">
      <b>Lightning</b>
      {#if sample}
        stand-in strikes, to show how they look
      {:else if storm}
        {storm.sure ? "storms forecast" : "storms possible"}
        {whenAt(storm.t, offset)}. No live strikes yet
      {:else}
        no storms forecast. No live strikes yet
      {/if}
    </p>
    {#if admin}
      <button
        type="button"
        class="mn-switch"
        role="switch"
        aria-checked={sample}
        on:click={() => (sample = !sample)}
      >
        <span>Stand-in lightning (admin)</span>
        <i></i>
      </button>
    {/if}
  {/if}

  <p class="credit">
    {#if tab === "radar"}
      Radar: RainViewer · last 2 hours · rings at 25, 50 and 100 km
    {:else}
      Forecast: Open-Meteo{forecast
        ? ` · ${clockAt(forecast.fetched, offset, true)}`
        : ""}{showFire
        ? " · fire danger is a guide, check your shire for bans"
        : ""}
    {/if}
  </p>
</div>

<style>
  .mn-wx {
    display: grid;
    gap: 9px;
    max-width: 26rem;
  }
  .head .pic {
    background: rgba(244, 241, 230, 0.12);
  }
  .head .pic :global(svg) {
    width: 40px;
    height: 40px;
  }
  .about {
    min-width: 0;
  }
  .about h2,
  .about p {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .about h2 {
    font-size: 1.1rem;
  }
  /* Farm or me: two halves of one small control, on the heading. */
  .where {
    display: flex;
    flex-shrink: 0;
    gap: 2px;
    padding: 2px;
    border-radius: 99px;
    background: var(--mn-band-wash, rgba(244, 241, 230, 0.14));
  }
  .where button {
    min-height: 32px;
    padding: 0 11px;
    border-radius: 99px;
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--mn-band-soft, rgba(244, 241, 230, 0.74));
  }
  .where button[aria-pressed="true"] {
    background: var(--mn-band-text, #f4f1e6);
    color: var(--mn-band, #15261c);
  }
  .tabs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 3px;
    padding: 3px;
    border-radius: 12px;
    background: var(--lp-paper);
    box-shadow: inset 0 0 0 1.5px var(--lp-line);
  }
  .tabs button {
    min-height: 36px;
    border-radius: 9px;
    font-size: 0.88rem;
    font-weight: 700;
    color: var(--lp-ink-soft);
  }
  .tabs button[aria-selected="true"] {
    background: var(--lp-ink);
    color: var(--lp-paper);
  }

  /* Now: four figures in a row. */
  .figs {
    display: grid;
    grid-template-columns: 1.5fr 1fr 1fr 1.2fr;
    gap: 6px;
  }
  .figs div {
    display: grid;
    gap: 1px;
    min-width: 0;
  }
  .figs strong {
    display: flex;
    align-items: center;
    gap: 3px;
    font-family: var(--lp-display);
    font-size: 1.45rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1.05;
  }
  .figs strong i,
  .hours .w i {
    display: inline-flex;
  }
  .figs span {
    overflow: hidden;
    font-size: 0.7rem;
    line-height: 1.25;
    color: var(--lp-ink-soft);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* A verdict a line: a light, what it is for, the word, and why. */
  .verdicts {
    display: grid;
    gap: 5px;
  }
  .verdicts li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 8px;
    min-width: 0;
    min-height: 42px;
    padding: 6px 12px 6px 10px;
    border-radius: 12px;
    background: var(--mn-block, var(--lp-paper));
    box-shadow: inset 0 0 0 1.5px var(--lp-line);
  }
  .verdicts i {
    flex-shrink: 0;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--tone);
  }
  .good {
    --tone: #1f8a4c;
  }
  .care {
    --tone: #e0a100;
  }
  .stop {
    --tone: #d1432f;
  }
  .verdicts .name {
    flex-shrink: 0;
    font-size: 0.86rem;
    font-weight: 600;
    color: var(--lp-ink-soft);
  }
  .verdicts strong {
    flex-shrink: 0;
    font-size: 0.98rem;
    font-weight: 800;
  }
  /* (Said in full: it drops to a line of its own when there isn't room.) */
  .verdicts .why {
    margin-left: auto;
    font-size: 0.8rem;
    color: var(--lp-ink-soft);
    white-space: nowrap;
  }
  .line {
    font-size: 0.86rem;
    line-height: 1.35;
    color: var(--lp-ink-soft);
  }
  .line b {
    font-weight: 800;
    color: var(--lp-ink);
  }

  /* Forecast: the hours scroll sideways, a narrow column each. */
  .hours {
    display: flex;
    gap: 2px;
    margin: 0 -14px;
    padding: 0 14px 2px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }
  .hours::-webkit-scrollbar {
    display: none;
  }
  .hours > div {
    display: grid;
    flex: 0 0 44px;
    justify-items: center;
    gap: 3px;
    padding: 6px 0 0;
    border-radius: 10px;
    font-size: 0.72rem;
  }
  .hours > div.night {
    background: var(--lp-paper-2);
  }
  .hours .t {
    font-family: var(--lp-mono);
    font-size: 0.6rem;
    font-weight: 700;
    color: var(--lp-ink-soft);
    white-space: nowrap;
  }
  .hours b {
    font-size: 0.92rem;
    font-weight: 800;
  }
  .hours .w {
    display: inline-flex;
    align-items: center;
    gap: 1px;
    color: var(--lp-ink-soft);
  }
  .hours .r {
    min-height: 0.95rem;
    font-weight: 700;
    color: #1d6fb8;
  }
  /* The spraying bar: one piece under each hour, so they read as a strip. */
  .hours em {
    width: calc(100% + 2px);
    height: 7px;
    background: var(--tone);
  }
  .key {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
    font-size: 0.7rem;
    color: var(--lp-ink-soft);
  }
  .key span {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .key i {
    width: 14px;
    height: 7px;
    border-radius: 2px;
    background: var(--tone);
  }
  .days {
    display: grid;
  }
  .days li {
    display: grid;
    grid-template-columns: 4.6rem 22px 4.4rem minmax(0, 1fr) 3.6rem;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    border-top: 1px solid var(--mn-hair, var(--lp-line));
    font-size: 0.86rem;
  }
  .days .d {
    font-weight: 700;
  }
  .days .temps {
    color: var(--lp-ink-soft);
  }
  .days .temps b {
    font-weight: 800;
    color: var(--lp-ink);
  }
  .days .rain {
    color: var(--lp-ink-faint);
  }
  .days .rain.wet {
    font-weight: 700;
    color: #1d6fb8;
  }
  .days small {
    font-size: 0.7rem;
    font-weight: 600;
    color: var(--lp-ink-soft);
  }
  .days .wind {
    text-align: right;
  }

  /* Radar: play, the bar, and the time the picture is for. */
  .reel {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .reel .play {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: var(--lp-ink);
    color: var(--lp-paper);
  }
  .reel .mn-scrub {
    flex: 1;
    min-width: 0;
  }
  .reel .at {
    display: grid;
    flex-shrink: 0;
    justify-items: end;
    font-family: var(--lp-mono);
    line-height: 1.15;
    white-space: nowrap;
  }
  .reel .at b {
    font-size: 0.82rem;
    font-weight: 700;
  }
  .reel .at small {
    font-size: 0.66rem;
    color: var(--lp-ink-soft);
  }
  .legend {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2px 8px;
    font-size: 0.7rem;
    color: var(--lp-ink-soft);
  }
  .legend .rainbar {
    grid-column: 1 / -1;
    height: 8px;
    border-radius: 99px;
    background: linear-gradient(
      to right,
      #cfe9f7,
      #7cc4ee,
      #2f86d8,
      #1f4fb0,
      #f2d21b,
      #f08a1c,
      #d7261e
    );
  }
  .legend .end {
    text-align: right;
  }
  .legend.strikes {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
  }
  .legend.strikes span {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .legend.strikes i {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    box-shadow: 0 0 0 1.5px #10160f;
  }
  .credit {
    font-size: 0.66rem;
    line-height: 1.3;
    color: var(--lp-ink-faint);
  }
</style>
