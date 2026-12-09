<script lang="ts">
  /**
   * Weather, beside the map (see Sheet.svelte for where it sits: a sheet
   * across the bottom of a phone that drags to any height, the side rail
   * on a wider screen). One view, made to be read at a glance, pictures
   * before words:
   *
   *  - The heading: the sky and the temperature, and the radar's switch
   *    (so it is in reach when this is folded away). While the radar is on,
   *    the heading also has a symbol for each thing it draws on the map
   *    (rain, lightning, wind): a tap takes that one off, or puts it back.
   *    Folded away, the heading goes on saying whether the season's job
   *    can be done.
   *  - Four figures, each under its picture: wind, humidity, Delta T, rain.
   *  - The working report, one card: what to do about the season's job
   *    (harvest in harvest; nobody picks it) in a few words, the fire
   *    danger on a three-step gauge, and the rain of the next two days
   *    drawn hour by hour. It advises; it doesn't say when a good spell
   *    ends, because the forecast isn't that sure. Rain and storms are
   *    what it gives a time for.
   *  - The week, a button a day; under it the hours of the day picked. A
   *    tap on an hour and the figures and the verdict above are that
   *    hour's.
   *
   * It is for the farm's centre, or for where you are standing.
   */
  import { createEventDispatcher, onDestroy, tick } from "svelte"
  import type { Readable } from "svelte/store"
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
    Droplets,
    ArrowLeft,
    Flame,
    House,
    LoaderCircle,
    LocateFixed,
    Moon,
    Radar,
    SprayCan,
    Sprout,
    Sun,
    Thermometer,
    Wheat,
    Wind,
    X,
    Zap,
  } from "lucide-svelte"
  import type { LngLat } from "$lib/components/mapnext/geo"
  import { forecastIcon, wmoDesc } from "$lib/utils/weather"
  import Sheet from "./Sheet.svelte"
  import { radarClock, type RadarControl, type RadarState } from "./radar"
  import {
    JOBS,
    clockAt,
    compass,
    dayAt,
    fireToday,
    focusFor,
    jobHours,
    jobNow,
    loadForecast,
    nextRain,
    stormAhead,
    type Focus,
    type Forecast,
    type Grade,
  } from "./weather"

  /** A sheet across the bottom (a phone), or in the side rail. */
  export let frame: "sheet" | "rail" = "sheet"
  /** The middle of the farm, and where this person is (when known). */
  export let farmAt: LngLat | null = null
  export let meAt: LngLat | null = null
  /** The map's radar: this card only has its switches. */
  export let radar: RadarControl | null = null

  const dispatch = createEventDispatcher<{
    close: void
    /** Back to the toolbox it was opened from. */
    back: void
    height: number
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

  let tucked = false
  let where: "farm" | "me" = kept.where === "me" ? "me" : "farm"
  // The place it is for. (Only one of the two may be known.)
  $: at = where === "me" && meAt ? meAt : (farmAt ?? meAt)
  // (To the forecast's own precision: walking about doesn't refetch it.)
  $: place = at ? `${at[0].toFixed(2)},${at[1].toFixed(2)}` : ""
  function setWhere(next: "farm" | "me") {
    where = next
    keep({ where: next })
  }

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
  onDestroy(() => clearInterval(refresh))

  $: now = forecast?.now ?? null
  $: offset = forecast?.offset ?? 0

  // ── The job it is read for: the season's ──
  $: job = at ? focusFor(at) : "harvest"
  $: jobName = JOBS.find((choice) => choice.key === job)?.label ?? ""
  $: JobIcon = job === "harvest" ? Wheat : job === "spray" ? SprayCan : Sprout

  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

  // ── The week, a button a day; under it the hours of the day picked ──
  const dayOf = (t: number, by: number) =>
    Math.floor((t + by * 1000) / 86_400_000)
  $: days = forecast?.days.slice(0, 7) ?? []
  $: allHours = forecast?.hours ?? []
  $: allGrades = forecast ? jobHours(forecast, job, allHours.length) : []
  /** Which day's hours are showing (0 is today: the next 24 hours). */
  let day = 0
  $: first =
    day === 0 || !days[day]
      ? 0
      : allHours.findIndex(
          (hour) =>
            dayOf(hour.t, offset) === dayOf(days[day].t + 43_200_000, offset),
        )
  $: hours = first < 0 ? [] : allHours.slice(first, first + 24)
  $: grades = first < 0 ? [] : allGrades.slice(first, first + 24)
  let strip: HTMLDivElement | null = null
  async function pickDay(next: number) {
    day = next
    await tick()
    // (Another day opens on its morning, not on its midnight.)
    const column = strip?.firstElementChild as HTMLElement | null
    if (strip)
      strip.scrollLeft = next === 0 ? 0 : 6 * ((column?.offsetWidth ?? 50) + 2)
  }
  /** The hour picked out (its time), when it isn't now. */
  let picked: number | null = null
  $: pickedAt =
    picked === null ? -1 : allHours.findIndex((hour) => hour.t === picked)
  // The figures showing: the picked hour's, or what it is doing now.
  $: shown = pickedAt > 0 ? allHours[pickedAt] : now
  $: verdict = !forecast
    ? null
    : pickedAt > 0
      ? (allGrades[pickedAt] ?? null)
      : jobNow(forecast, job)
  $: fire = forecast ? fireToday(forecast) : null
  $: rain = forecast ? nextRain(forecast) : null
  $: storm = forecast ? stormAhead(forecast) : null

  const mm = (amount: number) =>
    amount < 1 ? "<1 mm" : `${Math.round(amount)} mm`
  // (Said the way a column of the day says it: "3 pm", "tomorrow 6 am".)
  const clockDay = (t: number, by: number) => {
    const day = dayAt(t, by)
    const clock = clockAt(t, by)
    return day === "Today"
      ? clock
      : `${day === "Tomorrow" ? "tomorrow" : day} ${clock}`
  }
  /** The same, short enough for a tile: "3 pm", "Sat 6 am". */
  const shortDay = (t: number, by: number) =>
    dayAt(t, by) === "Today"
      ? clockAt(t, by)
      : `${WEEKDAYS[new Date(t + by * 1000).getUTCDay()]} ${clockAt(t, by)}`
  const when = (t: number, by: number) =>
    t <= Date.now() + 1_800_000 ? "now" : clockDay(t, by)
  const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

  // ── The working report ──
  // What to do about the job, by how the verdict stands: go, go carefully,
  // or hold off.
  const DOING: Record<Focus, [string, string, string]> = {
    harvest: ["Good to harvest", "Harvest with care", "Hold off harvesting"],
    spray: ["Good to spray", "Spray with care", "Hold off spraying"],
    seed: ["Good to seed", "Seed with care", "Hold off seeding"],
  }
  $: advice = !verdict
    ? ""
    : DOING[job][
        verdict.grade === "good" ? 0 : verdict.grade === "care" ? 1 : 2
      ]
  $: stormNote = !storm
    ? ""
    : `${storm.sure ? "Storms" : "Storms possible"} ${
        when(storm.t, offset) === "now"
          ? "now"
          : `from ${when(storm.t, offset)}`
      }`
  // Under it: what is in the way (when something is), and a storm coming.
  // For an hour picked out, which hour it is.
  $: about = !verdict
    ? ""
    : [
        pickedAt > 0 && shown ? capital(clockDay(shown.t, offset)) : "",
        verdict.grade !== "good" ? verdict.word : "",
        pickedAt > 0 ? "" : stormNote,
      ]
        .filter(Boolean)
        .join(" · ")
  // The rain of the next two days, a bar an hour; and where each new day
  // begins along it.
  $: lane = allHours.slice(0, 48)
  const barOf = (amount: number) =>
    amount < 0.2 ? 0 : Math.min(100, 28 + (amount / 4) * 72)
  $: marks = lane
    .map((hour, i) => ({ hour, i }))
    .filter(
      ({ hour, i }) =>
        i > 2 && new Date(hour.t + offset * 1000).getUTCHours() === 0,
    )
    .map(({ hour, i }) => ({
      at: (i / lane.length) * 100,
      label: WEEKDAYS[new Date(hour.t + offset * 1000).getUTCDay()],
    }))

  // Delta T has a colour only when it is what the job hangs on.
  const deltaGrade = (value: number): Grade =>
    value > 10 ? "stop" : value < 2 || value > 8 ? "care" : "good"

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

  const weekday = (t: number, by: number) =>
    WEEKDAYS[new Date(t + 43_200_000 + by * 1000).getUTCDay()]

  // ── The radar's switches ──
  let reel: Readable<RadarState> | undefined
  $: reel = radar?.state
</script>

<Sheet
  flat={frame === "rail"}
  bind:tucked
  label="Weather"
  open={0.38}
  on:height
>
  <svelte:fragment slot="head">
    {#if frame === "sheet"}
      <button
        type="button"
        class="back"
        aria-label="Back to the toolbox"
        on:click={() => dispatch("back")}
      >
        <ArrowLeft size={21} />
      </button>
    {/if}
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
      <!-- (Folded away, this line is what the sheet goes on saying.) -->
      <p>
        {#if tucked && verdict}
          <i class="light {verdict.grade}"></i>{jobName} · {verdict.word}
        {:else if failed}
          {failed}
        {:else}
          {where === "me" && meAt ? "Where you are" : "Farm centre"}
        {/if}
      </p>
    </div>
    {#if radar && $reel}
      <!-- (Here, so it is in reach when the sheet is folded away.) -->
      <button
        type="button"
        class="rad"
        aria-pressed={$reel.on}
        aria-label={$reel.on ? "Turn the radar off" : "Turn the radar on"}
        on:click={() => radar?.toggle()}
      >
        <Radar size={19} />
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
    {#if radar && $reel?.on && !tucked}
      <!-- What the radar is drawing on the map: a symbol each, and a tap
           takes that one off or puts it back. -->
      <div class="lay" role="group" aria-label="On the map">
        <button
          type="button"
          class="rain"
          class:none={!!$reel.failed}
          aria-pressed={$reel.rain}
          aria-label="Rain"
          title={$reel.failed || "Rain"}
          on:click={() => radar?.setLayer("rain", !$reel?.rain)}
        >
          <CloudRain size={19} />
        </button>
        <button
          type="button"
          class="bolt"
          class:none={!$reel.lightningFeed}
          disabled={!$reel.lightningFeed}
          aria-pressed={$reel.lightning && $reel.lightningFeed}
          aria-label="Lightning"
          title={$reel.lightningFeed
            ? "Lightning"
            : "No live lightning feed is connected yet"}
          on:click={() => radar?.setLayer("lightning", !$reel?.lightning)}
        >
          <Zap size={19} />
        </button>
        <button
          type="button"
          class="wind"
          aria-pressed={$reel.wind}
          aria-label="Wind"
          title="Wind"
          on:click={() => radar?.setLayer("wind", !$reel?.wind)}
        >
          <Wind size={19} />
        </button>
      </div>
    {/if}
  </svelte:fragment>

  {#if shown && forecast && verdict}
    <!-- ── The four figures that matter, each under its picture ── -->
    <div class="figs">
      <div title="Wind, km/h">
        <span class="ico">
          <i style="transform: rotate({shown.windFrom + 180}deg)">
            <ArrowUp size={17} strokeWidth={3} />
          </i>
        </span>
        <strong>{Math.round(shown.wind)}</strong>
        <small>{compass(shown.windFrom)} · {Math.round(shown.gust)}</small>
      </div>
      <div title="Humidity">
        <span class="ico"><Droplets size={17} /></span>
        <strong>{Math.round(shown.humidity)}</strong>
        <small>%</small>
      </div>
      <div
        title="Delta T"
        class={job === "spray" ? deltaGrade(shown.deltaT) : ""}
      >
        <span class="ico"><Thermometer size={17} /></span>
        <strong>{shown.deltaT.toFixed(1)}</strong>
        <small>ΔT</small>
      </div>
      <div title="Rain">
        <span class="ico"><CloudRain size={17} /></span>
        {#if pickedAt > 0}
          <strong>{shown.rain.toFixed(1)}</strong>
          <small
            >mm{shown.chance !== null
              ? ` · ${Math.round(shown.chance)}%`
              : ""}</small
          >
        {:else}
          <strong
            >{forecast.days[0] ? forecast.days[0].rain.toFixed(1) : "0"}</strong
          >
          <small>mm today</small>
        {/if}
      </div>
    </div>

    <!-- ── The working report, one card: what to do about the job, the
         fire danger on its gauge, the rain of the next two days ── -->
    <div class="cond {verdict.grade}">
      <div class="job">
        <span class="mark"><svelte:component this={JobIcon} size={19} /></span>
        <span class="words">
          <strong>{advice}</strong>
          {#if about}<small>{about}</small>{/if}
        </span>
      </div>
      {#if fire}
        <div
          class="row"
          title="Fire danger today (a guide: check your shire for bans)"
        >
          <span class="ico {fire.grade}"><Flame size={17} /></span>
          <span class="meter {fire.grade}" aria-hidden="true">
            <i></i><i></i><i></i>
          </span>
          <b>{fire.word}</b>
        </div>
      {/if}
      <div class="row" title="Rain, the next two days">
        <span class="ico wet"><CloudRain size={17} /></span>
        <span class="bars" aria-hidden="true">
          {#each lane as hour (hour.t)}
            <i class:zap={hour.code >= 95} style="height: {barOf(hour.rain)}%"
            ></i>
          {/each}
        </span>
        <b>
          {#if rain}
            {rain.now ? "Now" : shortDay(rain.from, offset)}
            <small>{mm(rain.mm)}</small>
          {:else}
            <span class="none">None</span>
          {/if}
        </b>
      </div>
      <div class="row axis" aria-hidden="true">
        <span></span>
        <span class="ticks">
          <i style="left: 0">Now</i>
          {#each marks as mark (mark.at)}
            <i style="left: {mark.at}%">{mark.label}</i>
          {/each}
        </span>
        <span></span>
      </div>
    </div>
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

  {#if forecast}
    <!-- ── The week, a button a day ── -->
    <div class="days" role="group" aria-label="The week">
      {#each days as one, i (one.t)}
        <button
          type="button"
          aria-pressed={day === i}
          on:click={() => pickDay(i)}
        >
          <span class="d">{i === 0 ? "Today" : weekday(one.t, offset)}</span>
          <svelte:component this={pictureOf(one.code, true)} size={21} />
          <b>{Math.round(one.max)}°</b>
          <span class="lo">{Math.round(one.min)}°</span>
          <span class="r">
            {one.rain >= 0.5
              ? one.rain < 10
                ? one.rain.toFixed(1)
                : Math.round(one.rain)
              : ""}
          </span>
        </button>
      {/each}
    </div>

    <!-- ── The hours of the day picked, a column each: a tap picks an
         hour out ── -->
    <div class="hours" role="group" aria-label="Hour by hour" bind:this={strip}>
      {#each hours as hour, i (hour.t)}
        {@const isNow = day === 0 && i === 0}
        <button
          type="button"
          class:night={!hour.day}
          aria-pressed={isNow ? pickedAt <= 0 : picked === hour.t}
          on:click={() => (picked = isNow || picked === hour.t ? null : hour.t)}
        >
          <span class="t">{isNow ? "Now" : clockAt(hour.t, offset)}</span>
          <svelte:component this={pictureOf(hour.code, hour.day)} size={21} />
          <b>{Math.round(hour.temp)}°</b>
          <span class="w">
            <i style="transform: rotate({hour.windFrom + 180}deg)">
              <ArrowUp size={11} strokeWidth={3} />
            </i>
            {Math.round(hour.wind)}
          </span>
          <span class="r">{hour.rain >= 0.2 ? hour.rain.toFixed(1) : ""}</span>
          <em class={grades[i]?.grade ?? "care"}></em>
        </button>
      {/each}
    </div>
  {/if}

  <div class="foot">
    {#if farmAt && meAt}
      <!-- ── Where it is for ── -->
      <div class="where" role="group" aria-label="Weather for">
        <button
          type="button"
          aria-pressed={where === "farm"}
          on:click={() => setWhere("farm")}
        >
          <House size={14} /> Farm
        </button>
        <button
          type="button"
          aria-pressed={where === "me"}
          on:click={() => setWhere("me")}
        >
          <LocateFixed size={14} /> Me
        </button>
      </div>
    {/if}
    <span class="credit">
      Open-Meteo{forecast
        ? ` · ${clockAt(forecast.fetched, offset, true)}`
        : ""}{$reel?.on && $reel.rain
        ? $reel.failed
          ? ` · Radar: ${$reel.failed}`
          : ` · Radar: RainViewer${$reel.time ? ` ${radarClock($reel.time)}` : ""}`
        : ""}{$reel?.on && $reel.lightning && $reel.lightningCredit
        ? ` · Lightning: ${$reel.lightningCredit}`
        : ""}
    </span>
  </div>
</Sheet>

<style>
  .good {
    --tone: #1f8a4c;
  }
  .care {
    --tone: #e0a100;
  }
  .stop {
    --tone: #d1432f;
  }

  /* ── The heading (what a folded sheet goes on showing) ── */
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
  .rad,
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
  /* Back to the toolbox: first in the heading. */
  .back {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 36px;
    margin: 0 -4px 0 -6px;
    border-radius: 50%;
    color: inherit;
  }

  /* ── Four figures in a row: a picture, the number, its unit ── */
  .figs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 5px;
  }
  .figs div {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: center;
    gap: 0 5px;
    min-width: 0;
    padding: 6px 7px 5px;
    border-radius: 12px;
    background: var(--mn-block, var(--lp-paper));
    box-shadow: inset 0 0 0 1.5px var(--lp-line);
  }
  .figs .ico {
    display: inline-flex;
    color: var(--lp-ink-soft);
  }
  .figs .ico i {
    display: inline-flex;
    color: var(--lp-ink);
  }
  .figs strong {
    font-family: var(--lp-display);
    font-size: 1.22rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1.1;
  }
  .figs small {
    grid-column: 1 / -1;
    overflow: hidden;
    font-size: 0.66rem;
    line-height: 1.25;
    color: var(--lp-ink-soft);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* (Delta T takes the verdict's colour when the job hangs on it.) */
  .figs div.good,
  .figs div.care,
  .figs div.stop {
    box-shadow: inset 0 0 0 2px var(--tone);
  }

  /* ── The working report: one card in the verdict's colour. What to do
     across the top; under it fire on a gauge and rain as bars ── */
  .cond {
    display: grid;
    gap: 7px;
    padding-bottom: 7px;
    overflow: hidden;
    border-radius: 14px;
    background: var(--mn-block, var(--lp-paper));
    box-shadow: inset 0 0 0 2px var(--tone);
  }
  .job {
    display: flex;
    align-items: center;
    gap: 9px;
    min-height: 50px;
    padding: 6px 10px 6px 7px;
    background: color-mix(in srgb, var(--tone) 14%, var(--lp-card));
    box-shadow: inset 0 0 0 2px var(--tone);
    border-radius: 14px 14px 0 0;
  }
  .mark {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: var(--tone);
    color: #fff;
  }
  .words {
    display: grid;
    flex: 1;
    min-width: 0;
  }
  .words strong {
    font-size: 1.02rem;
    font-weight: 800;
    line-height: 1.2;
  }
  .words small {
    font-size: 0.76rem;
    line-height: 1.3;
    color: var(--lp-ink-soft);
  }
  /* A row each for fire and rain: its picture, its drawing, its word. */
  .row {
    display: grid;
    grid-template-columns: 20px minmax(0, 1fr) 70px;
    align-items: center;
    gap: 8px;
    padding: 0 10px 0 11px;
  }
  .row .ico {
    display: inline-flex;
    color: var(--tone, var(--lp-ink-soft));
  }
  .row .wet {
    color: #1d6fb8;
  }
  .row b {
    overflow: hidden;
    font-size: 0.82rem;
    font-weight: 800;
    line-height: 1.2;
    text-align: right;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .row b small {
    display: block;
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--lp-ink-soft);
  }
  .row .none {
    color: var(--lp-ink-soft);
  }
  /* Fire: three steps (lower, high, extreme), filled as far as it goes. */
  .meter {
    display: flex;
    gap: 3px;
  }
  .meter i {
    flex: 1;
    height: 8px;
    border-radius: 99px;
    background: var(--lp-line);
  }
  .meter.good i:nth-child(1),
  .meter.care i:nth-child(-n + 2),
  .meter.stop i {
    background: var(--tone);
  }
  /* Rain: a bar an hour for two days, on a line (a storm's hours yellow). */
  .bars {
    display: flex;
    align-items: flex-end;
    gap: 1px;
    height: 20px;
    border-bottom: 2px solid var(--lp-line);
  }
  .bars i {
    flex: 1;
    min-width: 0;
    border-radius: 2px 2px 0 0;
    background: #2f8fd6;
  }
  .bars i.zap {
    min-height: 35%;
    background: #e0a100;
  }
  .axis {
    margin-top: -5px;
  }
  .ticks {
    position: relative;
    height: 12px;
  }
  .ticks i {
    position: absolute;
    top: 0;
    padding-left: 3px;
    border-left: 1.5px solid var(--lp-line);
    font-family: var(--lp-mono);
    font-size: 0.6rem;
    font-style: normal;
    font-weight: 700;
    line-height: 12px;
    color: var(--lp-ink-soft);
  }

  /* ── The radar's switch, and under it a symbol for each thing it is
     drawing on the map ── */
  .rad {
    box-shadow: inset 0 0 0 1.5px rgba(244, 241, 230, 0.35);
  }
  .rad[aria-pressed="true"] {
    background: #2f8fd6;
    box-shadow: none;
    color: #fff;
  }
  .lay {
    display: grid;
    flex: 0 0 calc(100% - 6px);
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }
  .lay button {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 36px;
    border-radius: 11px;
    box-shadow: inset 0 0 0 1.5px rgba(244, 241, 230, 0.2);
    color: rgba(244, 241, 230, 0.45);
  }
  .lay button[aria-pressed="true"] {
    background: rgba(244, 241, 230, 0.13);
    box-shadow: none;
    color: #f4f1e6;
  }
  .lay .rain[aria-pressed="true"] {
    color: #7cc4f8;
  }
  .lay .bolt[aria-pressed="true"] {
    color: #f7db5c;
  }
  /* (No radar picture, or no feed of strikes: there, but faint.) */
  .lay button.none {
    opacity: 0.45;
  }

  /* ── The week: a button a day ── */
  .days {
    display: grid;
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
    gap: 3px;
  }
  .days button {
    display: grid;
    justify-items: center;
    gap: 2px;
    min-width: 0;
    padding: 7px 0 5px;
    border-radius: 12px;
    background: var(--mn-block, var(--lp-paper));
    font-size: 0.76rem;
  }
  .days button[aria-pressed="true"] {
    background: var(--lp-ink);
    color: var(--lp-paper);
  }
  .days .d {
    font-family: var(--lp-mono);
    font-size: 0.64rem;
    font-weight: 700;
    opacity: 0.75;
  }
  .days b {
    font-size: 0.98rem;
    font-weight: 800;
  }
  .days .lo {
    opacity: 0.7;
  }
  .days .r,
  .hours .r {
    min-height: 0.95rem;
    font-weight: 700;
    color: #1d6fb8;
  }
  .days button[aria-pressed="true"] .r {
    color: #8cc8f5;
  }

  /* ── Its hours scroll sideways, a column each ── */
  .hours {
    display: flex;
    gap: 2px;
    margin: 0 -12px;
    padding: 2px 12px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }
  .hours::-webkit-scrollbar {
    display: none;
  }
  .hours button {
    display: grid;
    flex: 0 0 50px;
    justify-items: center;
    gap: 3px;
    padding: 7px 0 0;
    overflow: hidden;
    border-radius: 10px;
    font-size: 0.76rem;
  }
  .hours button.night {
    background: var(--lp-paper-2);
  }
  .hours button[aria-pressed="true"] {
    box-shadow: inset 0 0 0 2px var(--lp-ink);
  }
  .hours .t {
    font-family: var(--lp-mono);
    font-size: 0.66rem;
    font-weight: 700;
    color: var(--lp-ink-soft);
    white-space: nowrap;
  }
  .hours b {
    font-size: 1.02rem;
    font-weight: 800;
  }
  .hours .w {
    display: inline-flex;
    align-items: center;
    gap: 1px;
    color: var(--lp-ink-soft);
  }
  .hours .w i {
    display: inline-flex;
  }
  /* The job's bar: one piece under each hour, so they read as a strip. */
  .hours em {
    width: 100%;
    height: 7px;
    background: var(--tone);
  }

  /* ── Where it is for, and where it is from ── */
  .foot {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 24px;
  }
  .where {
    display: flex;
    gap: 4px;
  }
  .where button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 26px;
    padding: 0 9px;
    border-radius: 99px;
    font-size: 0.74rem;
    font-weight: 700;
    color: var(--lp-ink-soft);
  }
  .where button[aria-pressed="true"] {
    background: var(--lp-ink);
    color: var(--lp-paper);
  }
  .credit {
    margin-left: auto;
    font-size: 0.66rem;
    color: var(--lp-ink-faint, var(--lp-ink-soft));
  }
</style>
