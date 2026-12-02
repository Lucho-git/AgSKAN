/**
 * The radar, as a layer of the map in its own right. The page decides when
 * it is on: while the Weather tool is open, and after that for as long as
 * it has been kept on the map (a chip on the map says so, and turns it
 * off). It goes on playing whatever menu is opened or closed.
 *
 * Two pictures: a stand-in storm sized to the view (rain patches and
 * lightning strikes), and the real radar's last two hours, which is too
 * coarse to say much over a farm. A strike can be tapped: it says how long
 * ago it hit, when, and how far off.
 */
// @ts-expect-error -- no type declarations for mapbox-gl 1.x
import mapboxgl from "mapbox-gl"
import { get, writable, type Readable } from "svelte/store"
import type { LngLat } from "$lib/components/mapnext/geo"
import {
  STORM_SPAN,
  compass,
  loadRadar,
  sampleStorm,
  type Radar,
  type StormStrike,
} from "./weather"
import {
  STRIKE_LAYER,
  clearRadar,
  clearStorm,
  clearWeather,
  setRadarFrames,
  setRain,
  setStormStrikes,
  showRadarFrame,
} from "./weatherLayers"

export type RadarState = {
  on: boolean
  playing: boolean
  source: "sample" | "live"
  /** Where the bar is: a minute of the storm, or a frame of the radar. */
  at: number
  min: number
  max: number
  /** The moment the picture is for (ms since 1970). */
  time: number
  /** There is a picture to play. */
  ready: boolean
  failed: string
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MapLike = any

const km = (a: LngLat, b: LngLat) => {
  const lat = ((a[1] + b[1]) / 2) * (Math.PI / 180)
  return Math.hypot(
    (b[0] - a[0]) * 111.32 * Math.cos(lat),
    (b[1] - a[1]) * 110.54,
  )
}
const bearing = (from: LngLat, to: LngLat) => {
  const lat = ((from[1] + to[1]) / 2) * (Math.PI / 180)
  return (
    (Math.atan2((to[0] - from[0]) * Math.cos(lat), to[1] - from[1]) * 180) /
    Math.PI
  )
}
/** A time on the radar, as the device writes it: "3:26 pm". */
export const radarClock = (t: number) =>
  new Date(t)
    .toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    .toLowerCase()

/**
 * `from` says where distances are measured from, and what to call it
 * ("you", "the farm").
 */
export function createRadar(
  map: MapLike,
  from: () => { at: LngLat; name: string } | null,
) {
  const state = writable<RadarState>({
    on: false,
    playing: false,
    source: "sample",
    at: -20,
    min: -STORM_SPAN,
    max: STORM_SPAN,
    time: Date.now(),
    ready: false,
    failed: "",
  })
  let storm: ReturnType<typeof sampleStorm> | null = null
  let shown: StormStrike[] = []
  let radar: Radar | null = null
  let ticker: ReturnType<typeof setInterval> | undefined
  let refresh: ReturnType<typeof setInterval> | undefined
  let beat = 0
  let popup: MapLike = null
  let picked: number | null = null
  /** The reel was playing when a strike was picked: it goes on after. */
  let resume = false

  const set = (next: Partial<RadarState>) =>
    state.update((s) => ({ ...s, ...next }))

  // ── A strike picked out ──
  function describe(strike: StormStrike) {
    const now = get(state)
    const age = Math.round(strike.age)
    const where = from()
    const far = where ? km(where.at, strike.at) : null
    return (
      `<strong>${age < 1 ? "Just now" : `${age} min ago`}</strong>` +
      `<span>${radarClock(now.time - strike.age * 60_000)}</span>` +
      (far !== null && where
        ? `<span>${far < 10 ? far.toFixed(1) : Math.round(far)} km ${compass(
            bearing(where.at, strike.at),
          )} of ${where.name}</span>`
        : "")
    )
  }
  function unpick() {
    resume = false
    picked = null
    popup?.remove()
    popup = null
  }
  /** A tap on the map: true when it was on a strike (which is then shown). */
  function tap(point: { x: number; y: number }) {
    if (!get(state).on || !map.getLayer(STRIKE_LAYER)) return false
    const reach = 11
    const hits = map.queryRenderedFeatures(
      [
        [point.x - reach, point.y - reach],
        [point.x + reach, point.y + reach],
      ],
      { layers: [STRIKE_LAYER] },
    )
    // (The newest are drawn on top, and come first.)
    const id = hits[0]?.properties?.id as number | undefined
    const strike = shown.find((s) => s.id === id)
    if (id === undefined || !strike) return false
    // The reel holds still while a strike is read, and goes on after.
    const was = resume || get(state).playing
    unpick()
    pause()
    resume = was
    picked = id
    popup = new mapboxgl.Popup({
      closeButton: false,
      closeOnClick: true,
      offset: 12,
      className: "mn-strike",
      maxWidth: "240px",
    })
      .setLngLat(strike.at)
      .setHTML(describe(strike))
      .addTo(map)
    popup.on("close", () => {
      picked = null
      popup = null
      if (resume) play()
      resume = false
    })
    return true
  }

  // ── Drawing ──
  function drawSample(rain = true) {
    const now = get(state)
    if (!now.on || now.source !== "sample") return
    if (!storm) {
      // Made round the middle of what the map is showing, and to its size.
      const middle = map.getCenter()
      const edge = map.getBounds()
      const across =
        (edge.getEast() - edge.getWest()) *
        111.32 *
        Math.cos((middle.lat * Math.PI) / 180)
      storm = sampleStorm([middle.lng, middle.lat], across)
    }
    if (rain) setRain(map, storm.rain(now.at))
    shown = storm.strikes(now.at)
    setStormStrikes(map, shown)
    // The strike being read goes on ageing; gone from the hour, it closes.
    if (picked !== null) {
      const strike = shown.find((s) => s.id === picked)
      if (strike) popup?.setHTML(describe(strike))
      else unpick()
    }
  }
  async function fetchLive() {
    try {
      const got = await loadRadar()
      const now = get(state)
      if (!now.on || now.source !== "live") return
      if (!got.frames.length) throw new Error("No radar just now")
      const last = got.frames.length - 1
      const at = !radar || now.at >= now.max ? last : Math.min(now.at, last)
      radar = got
      setRadarFrames(map, got.frames, got)
      showRadarFrame(map, at)
      set({
        at,
        min: 0,
        max: last,
        time: got.frames[at].time * 1000,
        ready: true,
        failed: "",
      })
    } catch (problem) {
      set({ failed: problem instanceof Error ? problem.message : "No radar" })
    }
  }
  function tick() {
    const now = get(state)
    beat = (beat + 1) % 10
    if (now.source === "sample") {
      // Five minutes of storm a second, round and round.
      const at =
        now.at >= STORM_SPAN ? -STORM_SPAN : Math.min(STORM_SPAN, now.at + 0.5)
      set({ at, time: Date.now() + at * 60_000 })
      // (The rain is redrawn every other beat; the strikes on every one.)
      drawSample(beat % 2 === 0)
    } else if (radar && beat % 5 === 0) {
      const at = now.at >= now.max ? 0 : now.at + 1
      showRadarFrame(map, at)
      set({ at, time: radar.frames[at].time * 1000 })
    }
  }

  function play() {
    if (!get(state).on) return
    clearInterval(ticker)
    ticker = setInterval(tick, 100)
    set({ playing: true })
  }
  function pause() {
    clearInterval(ticker)
    set({ playing: false })
  }
  function begin(source: "sample" | "live") {
    clearInterval(refresh)
    unpick()
    if (source === "sample") {
      clearRadar(map)
      radar = null
      const at = -20
      set({
        source,
        at,
        min: -STORM_SPAN,
        max: STORM_SPAN,
        time: Date.now() + at * 60_000,
        ready: true,
        failed: "",
      })
      drawSample()
    } else {
      clearStorm(map)
      shown = []
      set({ source, at: 0, min: 0, max: 0, ready: false, failed: "" })
      fetchLive()
      // (A new frame is made every ten minutes.)
      refresh = setInterval(fetchLive, 300_000)
    }
  }

  return {
    state: state as Readable<RadarState>,
    turnOn() {
      if (get(state).on) return
      storm = null
      set({ on: true })
      begin(get(state).source)
      play()
    },
    turnOff() {
      if (!get(state).on) return
      clearInterval(ticker)
      clearInterval(refresh)
      unpick()
      clearWeather(map)
      storm = null
      radar = null
      shown = []
      set({ on: false, playing: false, ready: false })
    },
    play() {
      resume = false
      play()
    },
    pause() {
      resume = false
      pause()
    },
    /** Move the bar by hand (which stops it playing). */
    scrub(value: number) {
      resume = false
      pause()
      const now = get(state)
      const at = Math.max(now.min, Math.min(now.max, value))
      if (now.source === "sample") {
        set({ at, time: Date.now() + at * 60_000 })
        drawSample()
      } else if (radar) {
        showRadarFrame(map, at)
        set({ at, time: radar.frames[at].time * 1000 })
      }
    },
    setSource(source: "sample" | "live") {
      if (get(state).source === source) return
      begin(source)
    },
    tap,
    destroy() {
      clearInterval(ticker)
      clearInterval(refresh)
      unpick()
    },
  }
}

export type RadarControl = ReturnType<typeof createRadar>
