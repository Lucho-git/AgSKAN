<script lang="ts">
  /**
   * The weather, in brief, at the top of the toolbox: the sky's picture,
   * and beside it two lines.
   *
   *  - Above: the temperature and the sky in a word or two.
   *  - Below: the wind (which way it is going, and how hard), and a rain
   *    cloud only while it is raining.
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
    LoaderCircle,
    Radar,
  } from "lucide-svelte"
  import type { LngLat } from "$lib/components/mapnext/geo"
  import { forecastIcon, wmoDesc } from "$lib/utils/weather"
  import type { RadarControl, RadarState } from "./radar"
  import { compass, loadForecast, type Forecast } from "./weather"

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
  // (Raining now: the hour's rain, or what the sky is said to be doing.)
  $: raining =
    !!now &&
    (now.rain >= 0.2 ||
      (now.code >= 51 && now.code <= 67) ||
      (now.code >= 80 && now.code <= 82) ||
      now.code >= 95)

  let reel: Readable<RadarState> | undefined
  $: reel = radar?.state
</script>

<div class="wx">
  <button
    type="button"
    class="go"
    aria-label={now
      ? `Weather: ${Math.round(now.temp)} degrees, ${wmoDesc(now.code)}, wind ${Math.round(now.wind)} kilometres an hour from the ${compass(now.windFrom)}${raining ? ", raining" : ""}. Open the weather`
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
    <span class="about">
      {#if now}
        <strong>{Math.round(now.temp)}° · {wmoDesc(now.code)}</strong>
        <small>
          <i style="transform: rotate({now.windFrom + 180}deg)">
            <ArrowUp size={13} strokeWidth={3} />
          </i>
          {Math.round(now.wind)} km/h
          {#if raining}
            <i class="wet"><CloudRain size={15} /></i>
          {/if}
        </small>
      {:else}
        <strong>Weather</strong>
      {/if}
    </span>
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
  /* Classic: the old toolbox's weather button, a blue wash inside a blue
     line. */
  :global(.mn[data-ui="classic"]) .wx {
    border: 1px solid rgba(56, 189, 248, 0.3);
    border-radius: 14px;
    background: linear-gradient(
      135deg,
      rgba(56, 189, 248, 0.22),
      rgba(56, 189, 248, 0.05)
    );
    color: #fff;
    transition:
      border-color 0.2s ease,
      background 0.2s ease;
  }
  :global(.mn[data-ui="classic"]) .wx:hover {
    border-color: rgba(56, 189, 248, 0.55);
    background: linear-gradient(
      135deg,
      rgba(56, 189, 248, 0.32),
      rgba(56, 189, 248, 0.08)
    );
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
  .about {
    display: grid;
    flex: 1;
    min-width: 0;
  }
  .about strong {
    overflow: hidden;
    font-size: 1.02rem;
    font-weight: 800;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .about small {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 0.8rem;
    line-height: 1.3;
    opacity: 0.82;
  }
  .about i {
    display: inline-flex;
    flex-shrink: 0;
  }
  .about .wet {
    margin-left: 4px;
    color: #7cc4f8;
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
