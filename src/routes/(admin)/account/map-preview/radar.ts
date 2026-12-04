/**
 * The radar, as a layer of the map in its own right. Opening the Weather
 * tool puts it on the map, and there it stays, whatever is opened or closed
 * after, until it is switched off: by its switch in the weather's heading,
 * or by the cross on the chip the map shows while it is on.
 *
 * Three things, each with its own switch, all of them live and all of them
 * on unless switched off:
 *
 *  - Rain: the radar's newest picture, as it stands now, replaced when the
 *    next one is made (every ten minutes). It is coarse (a kilometre or so
 *    to a dot), so over one farm it is a wash of colour; zoomed out it is
 *    where the rain is.
 *  - Wind: the wind right now, drawn moving (see wind.ts).
 *  - Lightning: strikes, coloured by how long ago they hit. A strike can be
 *    tapped: it says how long ago, when, and how far off. This needs a
 *    feed of strikes; see `LIGHTNING` below.
 */
// @ts-expect-error -- no type declarations for mapbox-gl 1.x
import mapboxgl from "mapbox-gl"
import { get, writable, type Readable } from "svelte/store"
import type { LngLat } from "$lib/components/mapnext/geo"
import { compass, loadRadar } from "./weather"
import {
  STRIKE_LAYER,
  clearRadar,
  clearStrikes,
  clearWeather,
  setRadarFrames,
  setStrikes,
  showRadarFrame,
  type Strike,
} from "./weatherLayers"
import { createWind } from "./wind"

/**
 * Where live lightning comes from: the page plugs a feed in when it has
 * one (see lightningXweather.ts). With none, the Lightning switch says so.
 *
 * A feed is a function: it is told where to ask about (nowhere yet, while
 * that isn't known), calls `strike` for every strike as it comes (and for
 * the past two hours', as far as it has them, when it starts), and gives
 * back how to stop it.
 */
export type StrikeFeed = (
  around: () => LngLat | null,
  strike: (at: LngLat, t: number) => void,
) => () => void
export const LIGHTNING: {
  feed: StrikeFeed | null
  /** Whose strikes they are, to say so beside the map. */
  credit: string
  /**
   * Where the feed asks about: the page says (the farm). With nothing
   * said, it is the middle of the map.
   */
  around: (() => LngLat | null) | null
} = { feed: null, credit: "", around: null }

export type RadarLayer = "rain" | "lightning" | "wind"

export type RadarState = {
  on: boolean
  /** Which of the three are switched on. */
  rain: boolean
  lightning: boolean
  wind: boolean
  /** There is a feed of strikes to show. */
  lightningFeed: boolean
  /** Whose strikes they are. */
  lightningCredit: string
  /** The moment the rain picture showing is for (ms), once there is one. */
  time: number | null
  /** Why there is no rain picture. */
  failed: string
  /** The wind at the middle of the map, while it is being drawn. */
  windNow: { speed: number; from: number } | null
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

// ── What is remembered on this device ──
const KEPT = "agskan-map-next:radar"
type Kept = {
  rain?: boolean
  lightning?: boolean
  wind?: boolean
}
const kept: Kept = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEPT) ?? "{}") as Kept
  } catch {
    return {}
  }
})()
const keep = (next: Kept) => {
  Object.assign(kept, next)
  try {
    localStorage.setItem(KEPT, JSON.stringify(kept))
  } catch {
    // (A full or private store: it simply isn't remembered.)
  }
}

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
    rain: kept.rain !== false,
    lightning: kept.lightning !== false,
    wind: kept.wind !== false,
    lightningFeed: !!LIGHTNING.feed,
    lightningCredit: LIGHTNING.credit,
    time: null,
    failed: "",
    windNow: null,
  })
  const set = (next: Partial<RadarState>) =>
    state.update((s) => ({ ...s, ...next }))

  // ── Rain: the radar's newest picture ──
  let rainTime = 0
  let rainFetch: ReturnType<typeof setInterval> | undefined
  let rainOn = false
  async function fetchRain() {
    try {
      const got = await loadRadar()
      if (!rainOn) return
      // What the radar last saw (not what it expects to come).
      const seen = got.frames.filter((frame) => !frame.nowcast)
      const newest = seen[seen.length - 1]
      if (!newest) throw new Error("No radar just now")
      if (newest.time !== rainTime) {
        rainTime = newest.time
        setRadarFrames(map, [newest], got)
        showRadarFrame(map, 0)
      }
      set({ time: newest.time * 1000, failed: "" })
    } catch (problem) {
      set({ failed: problem instanceof Error ? problem.message : "No radar" })
    }
  }
  function startRain() {
    if (rainOn) return
    rainOn = true
    fetchRain()
    // (A new picture is made every ten minutes: it is looked for often
    // enough that the one showing is never long out of date.)
    rainFetch = setInterval(fetchRain, 120_000)
  }
  function stopRain() {
    if (!rainOn) return
    rainOn = false
    clearInterval(rainFetch)
    clearRadar(map)
    rainTime = 0
    set({ time: null, failed: "" })
  }

  // ── Wind ──
  const wind = createWind(map, (windNow) => set({ windNow }))

  // ── Lightning ──
  let strikes: Strike[] = []
  let nextId = 1
  let stopFeed: (() => void) | null = null
  let ageing: ReturnType<typeof setInterval> | undefined
  let popup: MapLike = null
  let picked: number | null = null
  let lightningOn = false

  function describe(strike: Strike) {
    const age = Math.round((Date.now() - strike.t) / 60_000)
    const where = from()
    const far = where ? km(where.at, strike.at) : null
    return (
      `<strong>${age < 1 ? "Just now" : `${age} min ago`}</strong>` +
      `<span>${radarClock(strike.t)}</span>` +
      (far !== null && where
        ? `<span>${far < 10 ? far.toFixed(1) : Math.round(far)} km ${compass(
            bearing(where.at, strike.at),
          )} of ${where.name}</span>`
        : "")
    )
  }
  function unpick() {
    picked = null
    popup?.remove()
    popup = null
  }
  function drawStrikes() {
    if (!lightningOn) return
    // (Two hours on, a strike is left off.)
    strikes = strikes.filter((strike) => Date.now() - strike.t < 7_200_000)
    setStrikes(map, strikes)
    if (picked === null) return
    const strike = strikes.find((one) => one.id === picked)
    if (strike) popup?.setHTML(describe(strike))
    else unpick()
  }
  let drawSoon: ReturnType<typeof setTimeout> | undefined
  function addStrike(at: LngLat, t: number) {
    strikes.push({ at, t, id: nextId++ })
    // (A feed of the whole world is a few strikes a second: the newest
    // few thousand are kept, and the map is redrawn at most once a second.)
    if (strikes.length > 6000) strikes = strikes.slice(-5000)
    drawSoon ??= setTimeout(() => {
      drawSoon = undefined
      drawStrikes()
    }, 900)
  }
  function startLightning() {
    if (lightningOn || !LIGHTNING.feed) return
    lightningOn = true
    stopFeed = LIGHTNING.feed(() => {
      if (LIGHTNING.around) return LIGHTNING.around()
      const middle = map.getCenter()
      return [middle.lng, middle.lat]
    }, addStrike)
    drawStrikes()
    // (They cool as they age, and the bubble's "min ago" keeps up.)
    ageing = setInterval(drawStrikes, 30_000)
  }
  function stopLightning() {
    if (!lightningOn) return
    lightningOn = false
    stopFeed?.()
    stopFeed = null
    clearInterval(ageing)
    clearTimeout(drawSoon)
    drawSoon = undefined
    unpick()
    clearStrikes(map)
    strikes = []
  }
  /** A tap on the map: true when it was on a strike (which is then shown). */
  function tap(point: { x: number; y: number }) {
    if (!lightningOn || !map.getLayer(STRIKE_LAYER)) return false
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
    const strike = strikes.find((one) => one.id === id)
    if (id === undefined || !strike) return false
    unpick()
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
    })
    return true
  }

  /** Put on the map what is switched on, and take off what isn't. */
  function apply() {
    const now = get(state)
    if (now.on && now.rain) startRain()
    else stopRain()
    if (now.on && now.wind) wind.start()
    else wind.stop()
    if (now.on && now.lightning) startLightning()
    else stopLightning()
  }
  function turn(on: boolean) {
    if (get(state).on === on) return
    set({
      on,
      lightningFeed: !!LIGHTNING.feed,
      lightningCredit: LIGHTNING.credit,
    })
    apply()
    if (!on) clearWeather(map)
  }

  return {
    state: state as Readable<RadarState>,
    /** The weather has been opened: the radar goes on the map. */
    show() {
      turn(true)
    },
    /** The cross on the map's chip. */
    hide() {
      turn(false)
    },
    /** The switch in the weather's heading. */
    toggle() {
      turn(!get(state).on)
    },
    /** One of the three, on or off (switching one on switches the radar on). */
    setLayer(layer: RadarLayer, on: boolean) {
      keep({ [layer]: on })
      set({ [layer]: on })
      if (on && !get(state).on) turn(true)
      else apply()
    },
    tap,
    /** A strike, from the feed (or from a test). */
    strike: addStrike,
    destroy() {
      stopRain()
      wind.stop()
      stopLightning()
    },
  }
}

export type RadarControl = ReturnType<typeof createRadar>
