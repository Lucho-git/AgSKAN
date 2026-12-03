<script lang="ts">
  /**
   * The weather, as one line at the top of the toolbox: pictures only.
   *
   *  - The sky and the temperature.
   *  - Whether the season's job can be done: its picture, in the verdict's
   *    colour.
   *  - The wind: which way it is going, and how hard.
   *  - A flame when the fire danger is up, and a cloud (or a bolt) when
   *    rain (or a storm) is on its way.
   *
   * A tap anywhere on it opens the weather itself (WeatherCard). The round
   * button at its end is the radar's switch, the same one the weather has:
   * it puts the radar on the map, or takes it off, from here.
   */
  import { createEventDispatcher, onDestroy } from "svelte"
  import type { Readable } from "svelte/store"
  import {
    ArrowUp,
    CloudRain,
    CloudSun,
    Flame,
    LoaderCircle,
    Radar,
    SprayCan,
    Sprout,
    Wheat,
    Zap,
  } from "lucide-svelte"
  import type { LngLat } from "$lib/components/mapnext/geo"
  import { forecastIcon, wmoDesc } from "$lib/utils/weather"
  import type { RadarControl, RadarState } from "./radar"
  import {
    JOBS,
    fireToday,
    focusFor,
    jobNow,
    loadForecast,
    nextRain,
    stormAhead,
    type Forecast,
  } from "./weather"

  /** The middle of the farm, and where this person is (when known). */
  export let farmAt: LngLat | null = null
  export let meAt: LngLat | null = null
  export let radar: RadarControl | null = null

  const dispatch = createEventDispatcher<{ open: void }>()

  // (For the place the weather itself was last set to: the farm, or me.)
  const forMe = (() => {
    try {
      const kept = JSON.parse(
        localStorage.getItem("agskan-map-next:weather") ?? "{}",
      ) as { where?: string }
      return kept.where === "me"
    } catch {
      return false
    }
  })()
  $: at = forMe && meAt ? meAt : (farmAt ?? meAt)
  $: place = at ? `${at[0].toFixed(2)},${at[1].toFixed(2)}` : ""

  let forecast: Forecast | null = null
  let failed = false
  let asked = ""
  $: if (place && place !== asked) fetchForecast(place)
  async function fetchForecast(key: string) {
    asked = key
    const [lng, lat] = key.split(",").map(Number)
    try {
      const got = await loadForecast([lng, lat])
      if (asked === key) {
        forecast = got
        failed = false
      }
    } catch {
      if (asked === key) failed = true
    }
  }
  const refresh = setInterval(() => {
    if (place) fetchForecast(place)
  }, 600_000)
  onDestroy(() => clearInterval(refresh))

  $: now = forecast?.now ?? null
  $: job = at ? focusFor(at) : "harvest"
  $: jobName = JOBS.find((choice) => choice.key === job)?.label ?? ""
  $: JobIcon = job === "harvest" ? Wheat : job === "spray" ? SprayCan : Sprout
  $: verdict = forecast ? jobNow(forecast, job) : null
  $: fire = forecast ? fireToday(forecast) : null
  $: rain = forecast ? nextRain(forecast) : null
  $: storm = forecast ? stormAhead(forecast) : null

  let reel: Readable<RadarState> | undefined
  $: reel = radar?.state
</script>

<div class="wx">
  <button
    type="button"
    class="go"
    aria-label={now && verdict
      ? `Weather: ${Math.round(now.temp)} degrees, ${wmoDesc(now.code)}. ${jobName}: ${verdict.word}. Open the weather`
      : "Open the weather"}
    on:click={() => dispatch("open")}
  >
    <span class="pic">
      {#if now}
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html forecastIcon(now.code)}
      {:else if failed}
        <CloudSun size={22} />
      {:else}
        <span class="mn-spin"><LoaderCircle size={18} /></span>
      {/if}
    </span>
    {#if now && verdict}
      <strong>{Math.round(now.temp)}°</strong>
      <i class="job {verdict.grade}" title="{jobName}: {verdict.word}">
        <svelte:component this={JobIcon} size={16} />
      </i>
      <span class="wind" title="Wind, km/h">
        <i style="transform: rotate({now.windFrom + 180}deg)">
          <ArrowUp size={15} strokeWidth={3} />
        </i>
        {Math.round(now.wind)}
      </span>
      {#if fire && fire.grade !== "good"}
        <i class="fire {fire.grade}" title="Fire danger: {fire.word}">
          <Flame size={18} />
        </i>
      {/if}
      {#if storm}
        <i class="zap" title="Storms about"><Zap size={18} /></i>
      {:else if rain}
        <i class="wet" title="Rain coming"><CloudRain size={18} /></i>
      {/if}
    {/if}
  </button>
  {#if radar && $reel}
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
</div>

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
  .wx {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 6px 8px 6px 6px;
    border-radius: 16px;
    background: var(--mn-band, #15261c);
    color: var(--mn-band-text, #f4f1e6);
  }
  .go {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 10px;
    min-width: 0;
    min-height: 44px;
    padding: 0 4px;
    overflow: hidden;
    border-radius: 12px;
    color: inherit;
    text-align: left;
  }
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
    width: 32px;
    height: 32px;
  }
  .pic .mn-spin :global(svg),
  .pic > :global(svg.lucide-icon) {
    width: 20px;
    height: 20px;
  }
  strong {
    font-family: var(--lp-display);
    font-size: 1.3rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1;
  }
  .go i {
    display: inline-flex;
    flex-shrink: 0;
  }
  .job {
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: var(--tone);
    color: #fff;
  }
  .wind {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 2px;
    font-size: 0.95rem;
    font-weight: 800;
  }
  .fire {
    color: var(--tone);
  }
  .wet {
    color: #7cc4f8;
  }
  .zap {
    color: #f7db5c;
  }
  .rad {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 38px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1.5px rgba(244, 241, 230, 0.35);
    color: inherit;
  }
  .rad[aria-pressed="true"] {
    background: #2f8fd6;
    box-shadow: none;
    color: #fff;
  }
</style>
