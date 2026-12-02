<script lang="ts">
  /**
   * Weather, beside the map (see Sheet.svelte for where it sits: a sheet
   * across the bottom of a phone that drags to any height, the side rail
   * on a wider screen). One view, made to be read at a glance, pictures
   * before words:
   *
   *  - The heading: the sky and the temperature. Folded away it goes on
   *    saying whether the season's job can be done.
   *  - Four figures, each under its picture: wind, humidity, Delta T, rain.
   *  - The verdict for the job of the season (harvest in harvest; nobody
   *    picks it). A tap opens what is behind it: the next good spell, rain,
   *    storms, fire danger, frost.
   *  - The radar: rain, lightning and wind on the map, each with its
   *    switch. The heading has the radar's own switch (so it is there when
   *    this is folded away), and "Keep on map" closes this and leaves the
   *    radar going (see radar.ts, and the page for when it is on).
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
    ChevronDown,
    Clock,
    Cloud,
    CloudDrizzle,
    CloudFog,
    CloudLightning,
    CloudMoon,
    CloudRain,
    CloudSnow,
    CloudSun,
    Droplets,
    Flame,
    House,
    LoaderCircle,
    LocateFixed,
    Moon,
    Pin,
    Radar,
    Snowflake,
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
    frostAhead,
    jobHours,
    jobNow,
    jobWindow,
    loadForecast,
    nextRain,
    stormAhead,
    type Forecast,
    type Grade,
  } from "./weather"

  /** A sheet across the bottom (a phone), or in the side rail. */
  export let frame: "sheet" | "rail" = "sheet"
  /** The middle of the farm, and where this person is (when known). */
  export let farmAt: LngLat | null = null
  export let meAt: LngLat | null = null
  /** The map's radar: this card only has its switch and its reel. */
  export let radar: RadarControl | null = null

  const dispatch = createEventDispatcher<{
    close: void
    height: number
    /** Close this, and leave the radar playing on the map. */
    keep: void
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
  $: spell = forecast ? jobWindow(forecast, job) : null
  $: fire = forecast ? fireToday(forecast) : null
  $: frost = forecast && job !== "harvest" ? frostAhead(forecast) : null
  $: rain = forecast ? nextRain(forecast) : null
  $: storm = forecast ? stormAhead(forecast) : null
  $: fireMatters = !!fire && (job === "harvest" || fire.peak >= 20)

  /** What is behind the verdict: shown on a tap. */
  let more = false
  const mm = (amount: number) =>
    amount < 1
      ? "under 1 mm"
      : `${amount < 10 ? amount.toFixed(1) : Math.round(amount)} mm`
  // (Said the way a column of the day says it: "3 pm", "tomorrow 6 am".)
  const clockDay = (t: number, by: number) => {
    const day = dayAt(t, by)
    const clock = clockAt(t, by)
    return day === "Today"
      ? clock
      : `${day === "Tomorrow" ? "tomorrow" : day} ${clock}`
  }
  const when = (t: number, by: number) =>
    t <= Date.now() + 1_800_000 ? "now" : clockDay(t, by)
  /** How long a good spell lasts (the forecast looks two days ahead). */
  const till = (t: number, by: number) =>
    t - Date.now() > 46 * 3_600_000
      ? "for the next 2 days"
      : `until ${clockDay(t, by)}`
  const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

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

  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
  const weekday = (t: number, by: number) =>
    WEEKDAYS[new Date(t + 43_200_000 + by * 1000).getUTCDay()]

  // ── The radar's switches ──
  let reel: Readable<RadarState> | undefined
  $: reel = radar?.state
  /** The Lightning switch was pressed, and there is no feed of strikes. */
  let noFeed = false
</script>

<Sheet
  flat={frame === "rail"}
  bind:tucked
  label="Weather"
  open={0.38}
  on:height
>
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

    <!-- ── Can the job be done? (A tap for what is behind it.) ── -->
    <div class="verdict {verdict.grade}" class:more>
      <button
        type="button"
        class="say"
        aria-expanded={more}
        on:click={() => (more = !more)}
      >
        <span class="job"><svelte:component this={JobIcon} size={19} /></span>
        <span class="words">
          <strong>{verdict.word}</strong>
          <small>
            {#if pickedAt > 0}
              {capital(clockDay(shown.t, offset))} · {verdict.why}
            {:else if verdict.grade === "good" && spell?.now}
              {jobName} · {till(spell.to, offset)}
            {:else}
              {jobName} · {verdict.why}
            {/if}
          </small>
        </span>
        <!-- (What else is about, as pictures: the words are a tap away.) -->
        <span class="flags">
          {#if rain}<i class="wet"><CloudRain size={15} /></i>{/if}
          {#if storm}<i class="zap"><Zap size={15} /></i>{/if}
          {#if fire && fireMatters && fire.grade !== "good"}
            <i class="hot"><Flame size={15} /></i>
          {/if}
          {#if frost}<i class="cold"><Snowflake size={15} /></i>{/if}
        </span>
        <span class="turn"><ChevronDown size={18} /></span>
      </button>
      {#if more}
        <ul>
          {#if spell && !spell.now}
            <li>
              <Clock size={16} />
              <b>Next good</b>
              <span
                >{capital(when(spell.from, offset))}, {till(
                  spell.to,
                  offset,
                )}</span
              >
            </li>
          {:else if !spell}
            <li>
              <Clock size={16} />
              <b>Next good</b>
              <span>Not in the next 2 days</span>
            </li>
          {/if}
          <li>
            <CloudRain size={16} />
            <b>Rain</b>
            <span>
              {#if rain}
                {rain.now ? "Now" : capital(when(rain.from, offset))} · {mm(
                  rain.mm,
                )}
              {:else}
                None for 2 days
              {/if}
            </span>
          </li>
          {#if storm}
            <li>
              <Zap size={16} />
              <b>{storm.sure ? "Storms" : "Storms possible"}</b>
              <span>{capital(when(storm.t, offset))}</span>
            </li>
          {/if}
          {#if fire && fireMatters}
            <li>
              <Flame size={16} />
              <b>Fire danger</b>
              <span>
                {fire.word} · {fire.peak}{fire.peak > fire.now + 2
                  ? ` · peaks ${when(fire.at, offset)}`
                  : ""}
                <em>A guide: check your shire for bans</em>
              </span>
            </li>
          {/if}
          {#if frost}
            <li>
              <Snowflake size={16} />
              <b>Frost</b>
              <span>{Math.round(frost.temp)}° · {when(frost.t, offset)}</span>
            </li>
          {/if}
        </ul>
      {/if}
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

  {#if radar && $reel}
    <!-- ── The radar: what is drawn on the map, a switch each. "Keep on
         map" closes this and leaves it going. ── -->
    <div class="radar" class:on={$reel.on}>
      <div class="top">
        <Radar size={18} />
        <span>
          Radar
          {#if $reel.on && $reel.rain && $reel.time}
            <small>{radarClock($reel.time)}</small>
          {/if}
        </span>
        {#if $reel.on}
          <button type="button" class="keep" on:click={() => dispatch("keep")}>
            <Pin size={15} /> Keep on map
          </button>
        {/if}
      </div>
      <div class="layers" role="group" aria-label="On the map">
        <button
          type="button"
          aria-pressed={$reel.on && $reel.rain}
          on:click={() => radar?.setLayer("rain", !($reel?.on && $reel.rain))}
        >
          <CloudRain size={17} /> Rain
        </button>
        <button
          type="button"
          class:none={!$reel.lightningFeed}
          aria-pressed={$reel.on && $reel.lightning && $reel.lightningFeed}
          on:click={() => {
            if (!$reel?.lightningFeed) noFeed = !noFeed
            else radar?.setLayer("lightning", !($reel.on && $reel.lightning))
          }}
        >
          <Zap size={17} /> Lightning
        </button>
        <button
          type="button"
          aria-pressed={$reel.on && $reel.wind}
          on:click={() => radar?.setLayer("wind", !($reel?.on && $reel.wind))}
        >
          <Wind size={17} /> Wind
        </button>
      </div>
      {#if noFeed && !$reel.lightningFeed}
        <p class="note">No live lightning feed is connected yet.</p>
      {:else if $reel.on && $reel.rain && $reel.failed}
        <p class="note">{$reel.failed}</p>
      {/if}
    </div>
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
        ? " · Radar: RainViewer"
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

  /* ── The verdict: its colour, the job's picture, a word ── */
  .verdict {
    border-radius: 14px;
    background: color-mix(in srgb, var(--tone) 13%, var(--lp-card));
    box-shadow: inset 0 0 0 2px var(--tone);
  }
  .say {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    min-height: 50px;
    padding: 6px 8px 6px 7px;
    text-align: left;
  }
  .job {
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
    overflow: hidden;
    font-size: 0.76rem;
    line-height: 1.3;
    color: var(--lp-ink-soft);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .flags {
    display: flex;
    flex-shrink: 0;
    gap: 3px;
  }
  .flags i {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 25px;
    height: 25px;
    border-radius: 50%;
    background: var(--lp-card);
    color: var(--lp-ink);
  }
  .flags .wet {
    color: #1d6fb8;
  }
  .flags .zap {
    background: #15261c;
    color: #f7db5c;
  }
  .flags .hot {
    color: #d1432f;
  }
  .flags .cold {
    color: #2f8fd6;
  }
  .turn {
    display: flex;
    flex-shrink: 0;
    color: var(--lp-ink-soft);
    transition: transform 0.15s ease;
  }
  .verdict.more .turn {
    transform: rotate(180deg);
  }
  .verdict ul {
    display: grid;
    gap: 7px;
    padding: 4px 11px 10px 15px;
  }
  .verdict li {
    display: grid;
    grid-template-columns: 18px auto 1fr;
    align-items: start;
    gap: 0 8px;
    font-size: 0.82rem;
    line-height: 1.35;
  }
  .verdict li :global(svg) {
    margin-top: 1px;
  }
  .verdict li b {
    font-weight: 800;
  }
  .verdict li span {
    color: var(--lp-ink-soft);
    text-align: right;
  }
  .verdict li em {
    display: block;
    font-size: 0.72rem;
    font-style: normal;
  }

  /* ── The radar: what is on the map, a switch each ── */
  .rad {
    box-shadow: inset 0 0 0 1.5px rgba(244, 241, 230, 0.35);
  }
  .rad[aria-pressed="true"] {
    background: #2f8fd6;
    box-shadow: none;
    color: #fff;
  }
  .radar {
    padding-bottom: 9px;
    border-radius: 14px;
    background: var(--mn-block, var(--lp-paper));
    box-shadow: inset 0 0 0 1.5px var(--lp-line);
  }
  .radar.on {
    box-shadow: inset 0 0 0 2px #2f8fd6;
  }
  .top {
    display: flex;
    /* (In the narrow rail the button drops to a line of its own.) */
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    min-height: 46px;
    padding: 7px 7px 7px 11px;
    font-size: 0.92rem;
    font-weight: 800;
  }
  .top span {
    flex: 1;
  }
  .top small {
    margin-left: 4px;
    font-family: var(--lp-mono);
    font-size: 0.74rem;
    font-weight: 700;
    color: var(--lp-ink-soft);
  }
  .keep {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 5px;
    min-height: 32px;
    margin-left: auto;
    padding: 0 12px 0 10px;
    border-radius: 99px;
    background: #2f8fd6;
    font-size: 0.8rem;
    font-weight: 800;
    color: #fff;
  }
  .layers {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 5px;
    padding: 0 9px;
  }
  .layers button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-width: 0;
    min-height: 38px;
    border-radius: 11px;
    background: var(--lp-card);
    box-shadow: inset 0 0 0 1.5px var(--lp-line);
    font-size: 0.8rem;
    font-weight: 800;
    color: var(--lp-ink-soft);
  }
  .layers button[aria-pressed="true"] {
    background: var(--lp-ink);
    box-shadow: none;
    color: var(--lp-paper);
  }
  /* (No feed of strikes: the switch is there, and says why it isn't.) */
  .layers button.none {
    opacity: 0.55;
  }
  .radar .note {
    padding: 7px 11px 0;
    font-size: 0.76rem;
    color: var(--lp-ink-soft);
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
