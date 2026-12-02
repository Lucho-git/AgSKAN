<script lang="ts">
  /**
   * Weather, beside the map (see Sheet.svelte for where it sits: a sheet
   * along the bottom of a phone that tucks away, the side rail on a wider
   * screen). Three sides to it:
   *
   *  - Now: what it is doing, and whether that suits the job in hand. The
   *    job is the season's (harvest in harvest, not spraying), or whatever
   *    the operation on the map is named for, and can be changed with a
   *    tap. A verdict a line, each with the one thing holding it back.
   *  - Forecast: the next day an hour a column, with a bar under it for
   *    the hours that suit that job, then the week.
   *  - Radar: rain and lightning played over the map where it is (it
   *    doesn't move the map). For now that is a stand-in storm round the
   *    farm; the coarse live radar can be switched to.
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
  import Sheet from "./Sheet.svelte"
  import {
    JOBS,
    STORM_SPAN,
    clockAt,
    compass,
    dayAt,
    fireToday,
    focusFor,
    frostAhead,
    jobHours,
    jobNow,
    jobWindow,
    loadForecast,
    loadRadar,
    nextRain,
    sampleStorm,
    stormAhead,
    whenAt,
    type Focus,
    type Forecast,
    type Grade,
    type Radar,
  } from "./weather"
  import {
    STRIKE_AGES,
    clearRadar,
    clearStorm,
    clearWeather,
    setRadarFrames,
    setRain,
    setStormStrikes,
    showRadarFrame,
  } from "./weatherLayers"

  /** The map itself (mapbox-gl), for the radar's layers. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export let map: any
  /** A sheet along the bottom (a phone), or in the side rail. */
  export let frame: "sheet" | "rail" = "sheet"
  /** The middle of the farm, and where this person is (when known). */
  export let farmAt: LngLat | null = null
  export let meAt: LngLat | null = null
  /** The job on the map: it decides what the weather is read for. */
  export let operation = ""

  const dispatch = createEventDispatcher<{ close: void }>()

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
  let tab: Tab = "now"
  let tucked = false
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
  // (Left open, it keeps itself fresh.)
  const refresh = setInterval(() => {
    if (place) fetchForecast(place)
  }, 600_000)

  $: now = forecast?.now ?? null
  $: offset = forecast?.offset ?? 0

  // ── The job it is read for ──
  // The season's (or the operation's), until another is tapped.
  let chosen: Focus | null = null
  $: job = chosen ?? (at ? focusFor(operation, at) : "harvest")
  $: jobName = JOBS.find((choice) => choice.key === job)?.label ?? ""
  $: verdict = forecast ? jobNow(forecast, job) : null
  $: spell = forecast ? jobWindow(forecast, job) : null
  $: fire = forecast ? fireToday(forecast) : null
  $: frost = forecast ? frostAhead(forecast) : null
  $: rain = forecast ? nextRain(forecast) : null
  $: storm = forecast ? stormAhead(forecast) : null

  type Row = {
    key: string
    name: string
    grade: Grade
    word: string
    why: string
  }
  // The job's own line first; then when it is next good; then what else
  // bears on it at this time of year.
  $: rows = (
    forecast && verdict
      ? [
          {
            key: "job",
            name: jobName,
            grade: verdict.grade,
            word: verdict.word,
            why:
              verdict.grade === "good" && spell?.now
                ? `Until ${clockAt(spell.to, offset)}`
                : verdict.why,
          },
          verdict.grade !== "good" &&
            spell && {
              key: "next",
              name: "Next good",
              grade: "good" as Grade,
              word: whenAt(spell.from, offset).replace(/^at /, ""),
              why: `until ${clockAt(spell.to, offset)}`,
            },
          fire &&
            (job === "harvest" || fire.peak >= 20) && {
              key: "fire",
              name: "Fire danger",
              grade: fire.grade,
              word: `${fire.word} · ${fire.peak}`,
              why:
                fire.peak > fire.now + 2
                  ? `Peaks ${whenAt(fire.at, offset)}`
                  : "Guide only",
            },
          frost &&
            job !== "harvest" && {
              key: "frost",
              name: "Frost",
              grade: "care" as Grade,
              word: `${Math.round(frost.temp)}°`,
              why: whenAt(frost.t, offset),
            },
        ]
      : []
  ).filter(Boolean) as Row[]

  // ── Hour by hour ──
  $: hours = forecast?.hours.slice(0, 24) ?? []
  $: hourGrades = forecast ? jobHours(forecast, job, 24) : []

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

  // ── Rain and lightning, on the map where it is ──
  // "sample": a made-up storm round the place, fine enough to lay over
  // paddocks. "live": the real radar, which is too coarse to say much at
  // farm scale but is true.
  let source: "sample" | "live" = "sample"
  let onMap = false
  let playing = false
  let ticker: ReturnType<typeof setInterval> | undefined
  /** Sample: minutes from now, -60 to 60. */
  let minute = -20
  let storm0: ReturnType<typeof sampleStorm> | null = null
  /** Live: the frames, and which is showing. */
  let radar: Radar | null = null
  let radarFailed = ""
  let frameAt = 0
  let radarTimer: ReturnType<typeof setInterval> | undefined
  let beat = 0

  function drawSample() {
    if (!onMap || source !== "sample") return
    // (Made round the middle of what the map is showing when it is opened,
    // so it is over the paddocks being looked at.)
    if (!storm0) {
      const middle = map.getCenter()
      const edge = map.getBounds()
      // (How many kilometres the view is across: the storm is sized to it.)
      const across =
        (edge.getEast() - edge.getWest()) *
        111.32 *
        Math.cos((middle.lat * Math.PI) / 180)
      storm0 = sampleStorm([middle.lng, middle.lat], across)
    }
    // The rain is redrawn every other beat; the strikes on every one.
    if (!playing || beat === 0) setRain(map, storm0.rain(minute))
    setStormStrikes(map, storm0.strikes(minute))
  }
  async function fetchRadar() {
    try {
      const got = await loadRadar()
      if (!onMap || source !== "live") return
      if (!got.frames.length) throw new Error("No radar frames just now")
      const wasLast = !radar || frameAt >= radar.frames.length - 1
      radar = got
      radarFailed = ""
      setRadarFrames(map, got.frames, got)
      frameAt = wasLast
        ? got.frames.length - 1
        : Math.min(frameAt, got.frames.length - 1)
      showRadarFrame(map, frameAt)
    } catch (problem) {
      radarFailed = problem instanceof Error ? problem.message : "No radar"
    }
  }
  function tick() {
    if (source === "sample") {
      // Five minutes of storm a second, round and round.
      beat = (beat + 1) % 2
      minute =
        minute >= STORM_SPAN ? -STORM_SPAN : Math.min(STORM_SPAN, minute + 0.5)
      drawSample()
    } else if (radar) {
      // (A frame every half second.)
      beat = (beat + 1) % 5
      if (beat) return
      frameAt = frameAt >= radar.frames.length - 1 ? 0 : frameAt + 1
      showRadarFrame(map, frameAt)
    }
  }
  function play() {
    playing = true
    clearInterval(ticker)
    ticker = setInterval(tick, 100)
  }
  function stop() {
    playing = false
    clearInterval(ticker)
  }
  function start(next: "sample" | "live") {
    source = next
    clearInterval(radarTimer)
    if (next === "sample") {
      clearRadar(map)
      drawSample()
    } else {
      clearStorm(map)
      fetchRadar()
      // (A new frame is made every ten minutes.)
      radarTimer = setInterval(fetchRadar, 300_000)
    }
  }
  function openRadar() {
    onMap = true
    start(source)
    play()
  }
  function closeRadar() {
    if (!onMap) return
    onMap = false
    storm0 = null
    stop()
    clearInterval(radarTimer)
    clearWeather(map)
  }
  $: if (tab === "radar" && !onMap && map) openRadar()
  $: if (tab !== "radar" && onMap) closeRadar()
  function scrub(value: number) {
    stop()
    if (source === "sample") {
      minute = value
      drawSample()
    } else if (radar) {
      frameAt = Math.max(0, Math.min(radar.frames.length - 1, value))
      showRadarFrame(map, frameAt)
    }
  }
  let clock = Date.now()
  const ticking = setInterval(() => (clock = Date.now()), 30_000)
  /** "now", "in 20 min", "20 min ago". */
  const offBy = (minutes: number) => {
    const m = Math.round(minutes)
    return m === 0 ? "now" : m > 0 ? `in ${m} min` : `${-m} min ago`
  }
  $: liveFrame = radar?.frames[frameAt] ?? null
  $: reelTime =
    source === "sample"
      ? clockAt(clock + minute * 60_000, offset, true)
      : liveFrame
        ? clockAt(liveFrame.time * 1000, offset, true)
        : ""
  $: reelOff =
    source === "sample"
      ? offBy(minute)
      : liveFrame
        ? offBy((liveFrame.time * 1000 - clock) / 60_000)
        : ""
  $: reelReady = source === "sample" ? onMap : !!liveFrame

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

<Sheet flat={frame === "rail"} bind:tucked label="Weather">
  <svelte:fragment slot="head">
    <span class="pic">
      {#if now}
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html forecastIcon(now.code)}
      {:else}
        <span class="mn-spin"><LoaderCircle size={20} /></span>
      {/if}
    </span>
    <div class="about">
      {#if now}
        <h2>{Math.round(now.temp)}° · {wmoDesc(now.code)}</h2>
      {:else}
        <h2>{failed ? "No forecast" : "Weather"}</h2>
      {/if}
      <!-- (Tucked away, this line is what the sheet goes on saying.) -->
      <p>
        {#if tab === "radar" && reelReady}
          Radar · {reelTime} · {reelOff}
        {:else if verdict}
          <i class="light {verdict.grade}"></i>{jobName}: {verdict.word}
        {:else if failed}
          {failed}
        {:else}
          {where === "me" && meAt ? "Where you are" : "Farm centre"}
        {/if}
      </p>
    </div>
    {#if tab === "radar" && reelReady && tucked}
      <button
        type="button"
        class="mini"
        aria-label={playing ? "Pause" : "Play"}
        on:click={() => (playing ? stop() : play())}
      >
        {#if playing}
          <Pause size={17} fill="currentColor" />
        {:else}
          <Play size={17} fill="currentColor" />
        {/if}
      </button>
    {/if}
    {#if frame === "sheet"}
      <button
        type="button"
        class="shut"
        aria-label="Close the weather"
        on:click={() => dispatch("close")}
      >
        <X size={21} />
      </button>
    {/if}
  </svelte:fragment>

  <div class="tabs" role="tablist" aria-label="Weather">
    {#each TABS as choice (choice.key)}
      <button
        type="button"
        role="tab"
        aria-selected={tab === choice.key}
        on:click={() => (tab = choice.key)}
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
              <ArrowUp size={14} strokeWidth={3} />
            </i>
            {Math.round(now.wind)}
          </strong>
          <span>{compass(now.windFrom)} · gusts {Math.round(now.gust)}</span>
        </div>
        <div>
          <strong>{Math.round(now.humidity)}%</strong>
          <span>Humidity</span>
        </div>
        <div>
          <strong>{now.deltaT.toFixed(1)}</strong>
          <span>Delta T</span>
        </div>
        <div>
          <strong
            >{forecast.days[0] ? forecast.days[0].rain.toFixed(1) : "0"}</strong
          >
          <span>mm today</span>
        </div>
      </div>

      {#if farmAt && meAt}
        <!-- ── Where it is for ── -->
        <div class="where" role="group" aria-label="Weather for">
          <button
            type="button"
            aria-pressed={where === "farm"}
            on:click={() => setWhere("farm")}>Farm centre</button
          >
          <button
            type="button"
            aria-pressed={where === "me"}
            on:click={() => setWhere("me")}>Where I am</button
          >
        </div>
      {/if}

      <!-- ── The job it is read for (the season's, unless another is tapped) ── -->
      <div class="jobs" role="group" aria-label="Conditions for">
        {#each JOBS as choice (choice.key)}
          <button
            type="button"
            aria-pressed={job === choice.key}
            on:click={() => (chosen = choice.key)}
          >
            {choice.label}
          </button>
        {/each}
      </div>
      <ul class="verdicts">
        {#each rows as row (row.key)}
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
            <span class="r">{hour.rain >= 0.2 ? hour.rain.toFixed(1) : ""}</span
            >
            <em
              class={hourGrades[i]?.grade ?? "care"}
              title="{jobName}: {hourGrades[i]?.word ?? ''}"
            ></em>
          </div>
        {/each}
      </div>
      <p class="key">
        <span><i class="good"></i>Good for {jobName.toLowerCase()}</span>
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
    <!-- ── The picture is on the map; this is only its reel ── -->
    {#if reelReady}
      <div class="reel">
        <button
          type="button"
          class="play"
          aria-label={playing ? "Pause" : "Play"}
          on:click={() => (playing ? stop() : play())}
        >
          {#if playing}
            <Pause size={19} fill="currentColor" />
          {:else}
            <Play size={19} fill="currentColor" />
          {/if}
        </button>
        {#if source === "sample"}
          <input
            class="mn-scrub"
            type="range"
            min={-STORM_SPAN}
            max={STORM_SPAN}
            step="1"
            value={minute}
            aria-label="Time"
            style="--done: {(
              ((minute + STORM_SPAN) / (STORM_SPAN * 2)) *
              100
            ).toFixed(1)}%"
            on:input={(e) => scrub(Number(e.currentTarget.value))}
          />
        {:else if radar}
          <input
            class="mn-scrub"
            type="range"
            min="0"
            max={radar.frames.length - 1}
            step="1"
            value={frameAt}
            aria-label="Time"
            style="--done: {(
              (frameAt / Math.max(1, radar.frames.length - 1)) *
              100
            ).toFixed(1)}%"
            on:input={(e) => scrub(Number(e.currentTarget.value))}
          />
        {/if}
        <span class="at">
          <b>{reelTime}</b>
          <small>{reelOff}</small>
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
    <div class="src" role="group" aria-label="What is showing">
      <button
        type="button"
        aria-pressed={source === "sample"}
        on:click={() => source !== "sample" && start("sample")}
      >
        Sample storm
      </button>
      <button
        type="button"
        aria-pressed={source === "live"}
        on:click={() => source !== "live" && start("live")}
      >
        Live radar
      </button>
    </div>
    <div class="legend">
      <span class="rainbar" aria-hidden="true"></span>
      <span>Light rain</span>
      <span class="end">Heavy</span>
    </div>
    {#if source === "sample"}
      <div class="legend strikes">
        {#each STRIKE_AGES.slice(0, 4) as age}
          <span><i style="background: {age.colour}"></i>{age.label}</span>
        {/each}
        <span>since a strike</span>
      </div>
    {/if}
  {/if}

  <p class="credit">
    {#if tab !== "radar"}
      Forecast: Open-Meteo{forecast
        ? ` · ${clockAt(forecast.fetched, offset, true)}`
        : ""}{job === "harvest" && tab === "now"
        ? " · fire danger is a guide, check your shire for bans"
        : ""}
    {:else if source === "sample"}
      A made-up storm, to show how rain and lightning will look. Not real
      weather.
    {:else}
      Radar: RainViewer, the last 2 hours. Coarse at farm scale: zoom out to see
      it. No live lightning yet.
    {/if}
  </p>
</Sheet>

<style>
  /* ── The heading (what a tucked sheet goes on showing) ── */
  .pic {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border-radius: 12px;
    background: rgba(244, 241, 230, 0.12);
  }
  .pic :global(svg) {
    width: 34px;
    height: 34px;
  }
  .about {
    flex: 1;
    min-width: 0;
  }
  .about h2,
  .about p {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .about h2 {
    font-size: 1.02rem;
    font-weight: 800;
    line-height: 1.2;
    color: inherit;
  }
  .about p {
    font-size: 0.8rem;
    line-height: 1.3;
    opacity: 0.82;
  }
  .light {
    display: inline-block;
    width: 9px;
    height: 9px;
    margin-right: 5px;
    border-radius: 50%;
    background: var(--tone);
  }
  .mini,
  .shut {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    color: inherit;
  }
  .mini {
    background: var(--lp-yellow, #f7db5c);
    color: #15261c;
  }
  /* Farm or me: two plain words, the one in use underlined. */
  .where {
    display: flex;
    gap: 14px;
    font-size: 0.78rem;
  }
  .where button {
    min-height: 26px;
    font-weight: 700;
    color: var(--lp-ink-faint);
  }
  .where button[aria-pressed="true"] {
    color: var(--lp-ink);
    text-decoration: underline;
    text-decoration-thickness: 2px;
    text-underline-offset: 4px;
  }

  .tabs,
  .jobs,
  .src {
    display: grid;
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
    gap: 3px;
    padding: 3px;
    border-radius: 12px;
    background: var(--lp-paper);
    box-shadow: inset 0 0 0 1.5px var(--lp-line);
  }
  .tabs button,
  .jobs button,
  .src button {
    min-height: 34px;
    border-radius: 9px;
    font-size: 0.84rem;
    font-weight: 700;
    color: var(--lp-ink-soft);
  }
  .tabs button[aria-selected="true"],
  .src button[aria-pressed="true"] {
    background: var(--lp-ink);
    color: var(--lp-paper);
  }
  /* (The job is a lighter choice than the tab above it.) */
  .jobs {
    gap: 5px;
    padding: 0;
    background: none;
    box-shadow: none;
  }
  .jobs button {
    min-height: 32px;
    border-radius: 99px;
    box-shadow: inset 0 0 0 1.5px var(--lp-line);
    font-size: 0.8rem;
  }
  .jobs button[aria-pressed="true"] {
    background: var(--lp-yellow);
    box-shadow: inset 0 0 0 1.5px #15261c;
    color: #15261c;
  }

  /* Now: four figures in a row. */
  .figs {
    display: grid;
    grid-template-columns: 1.35fr 1fr 1fr 1fr;
    gap: 4px;
  }
  .figs div {
    display: grid;
    gap: 1px;
    min-width: 0;
  }
  .figs strong {
    display: flex;
    align-items: center;
    gap: 2px;
    font-family: var(--lp-display);
    font-size: 1.3rem;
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
    font-size: 0.66rem;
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
    gap: 1px 7px;
    min-width: 0;
    min-height: 40px;
    padding: 6px 11px 6px 10px;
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
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--lp-ink-soft);
  }
  .verdicts strong {
    flex-shrink: 0;
    font-size: 0.95rem;
    font-weight: 800;
  }
  /* (Said in full: it drops to a line of its own when there isn't room.) */
  .verdicts .why {
    margin-left: auto;
    font-size: 0.78rem;
    color: var(--lp-ink-soft);
  }
  .line {
    font-size: 0.84rem;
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
    margin: 0 -12px;
    padding: 0 12px 2px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }
  .hours::-webkit-scrollbar {
    display: none;
  }
  .hours > div {
    display: grid;
    flex: 0 0 42px;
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
  /* The job's bar: one piece under each hour, so they read as a strip. */
  .hours em {
    width: calc(100% + 2px);
    height: 7px;
    background: var(--tone);
  }
  .key {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 3px 10px;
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
    grid-template-columns: 4.4rem 20px 4.2rem minmax(0, 1fr) 3.2rem;
    align-items: center;
    gap: 5px;
    min-height: 32px;
    border-top: 1px solid var(--mn-hair, var(--lp-line));
    font-size: 0.84rem;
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
    gap: 9px;
    min-width: 0;
  }
  .reel .play {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 42px;
    height: 42px;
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
    font-size: 0.8rem;
    font-weight: 700;
  }
  .reel .at small {
    font-size: 0.64rem;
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
      #a9d8f5,
      #4a98e3,
      #2157bd,
      #f2d21b,
      #f08a1c
    );
  }
  .legend .end {
    text-align: right;
  }
  .legend.strikes {
    display: flex;
    flex-wrap: wrap;
    gap: 3px 9px;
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
    font-size: 0.64rem;
    line-height: 1.3;
    color: var(--lp-ink-faint);
  }
</style>
