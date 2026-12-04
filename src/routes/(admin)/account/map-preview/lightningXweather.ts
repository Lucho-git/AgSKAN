/**
 * Live lightning from Xweather (Vaisala's network; a licensed feed).
 *
 * What the plan in use gives (the free Developer plan, at the time of
 * writing): the strikes of the last five minutes within 100 km of a point,
 * and nothing older. Each request counts as ten of the plan's 15,000 a
 * month, so 1,500 requests a month. So:
 *
 *  - It asks around the place it is given (the farm), every four and a
 *    half minutes (the five-minute windows overlap, and a strike seen
 *    twice is kept once), and again if that place is a long way from the
 *    last. Not while the page is hidden. Strikes further off than 100 km
 *    from the farm are not seen at all.
 *  - The past is what this device has seen: strikes are kept here for two
 *    hours and put back when the feed starts again, so a reload, or the
 *    radar switched off and on, doesn't begin from an empty map. A map
 *    only just opened has the last five minutes and builds from there.
 *
 * The key is read from VITE_XWEATHER_CLIENT_ID and
 * VITE_XWEATHER_CLIENT_SECRET (the local, uncommitted .env). With neither
 * set there is no feed, and the Lightning switch says so. A key in the
 * page can be read by anyone who opens it: before this goes to customers
 * the request belongs behind a server of ours, which can also share one
 * request (and one two-hour memory) between everyone on a farm.
 */
import type { LngLat } from "$lib/components/mapnext/geo"
import type { StrikeFeed } from "./radar"

const ID = (import.meta.env.VITE_XWEATHER_CLIENT_ID ?? "") as string
const SECRET = (import.meta.env.VITE_XWEATHER_CLIENT_SECRET ?? "") as string
/** There is a key to ask with. */
export const xweatherReady = !!(ID && SECRET)

const EVERY = 270_000
/** Asked again when the place has moved this far (km), at most once a minute. */
const MOVED = 60
const TWO_HOURS = 7_200_000

// ── What has been seen, kept on this device ──
const KEPT = "agskan-map-next:lightning-strikes"
/** Where (lng, lat) and when (ms). */
type Seen = [number, number, number]
const keyOf = (one: Seen) => `${Math.round(one[2] / 1000)}|${one[0]}|${one[1]}`
let seen: Seen[] = (() => {
  try {
    // (The test feed this replaced kept its own: those are let go.)
    localStorage.removeItem("agskan-map-next:lightning-test-strikes")
    // (Stored flat, the time in seconds, to keep it small.)
    const flat = JSON.parse(localStorage.getItem(KEPT) ?? "[]") as number[]
    const list: Seen[] = []
    for (let i = 0; i + 2 < flat.length; i += 3)
      list.push([flat[i], flat[i + 1], flat[i + 2] * 1000])
    return list
  } catch {
    return []
  }
})()
const known = new Set(seen.map(keyOf))
function trim() {
  const from = Date.now() - TWO_HOURS
  if (seen.length && (seen[0][2] <= from || seen.length > 5000)) {
    seen = seen.filter((one) => one[2] > from).slice(-5000)
    known.clear()
    for (const one of seen) known.add(keyOf(one))
  }
}
function store() {
  trim()
  try {
    localStorage.setItem(
      KEPT,
      JSON.stringify(seen.flatMap(([lng, lat, t]) => [lng, lat, t / 1000])),
    )
  } catch {
    // (A full or private store: they simply aren't kept.)
  }
}

const km = (a: LngLat, b: LngLat) => {
  const lat = ((a[1] + b[1]) / 2) * (Math.PI / 180)
  return Math.hypot(
    (b[0] - a[0]) * 111.32 * Math.cos(lat),
    (b[1] - a[1]) * 110.54,
  )
}

type Answer = {
  success?: boolean
  error?: { code?: string; description?: string } | null
  response?: {
    loc?: { long?: number; lat?: number }
    ob?: { timestamp?: number }
  }[]
}

// ── When and where it last asked ──
// (Kept too, so the radar switched off and on, or a reload, doesn't spend
// a request on what was asked for a minute ago.)
const ASKED = "agskan-map-next:lightning-asked"
let askedAt: LngLat | null = null
let asked = 0
/** After a refusal (the month's allowance spent, say) it waits. */
let holdUntil = 0
try {
  const [lng, lat, t] = JSON.parse(
    localStorage.getItem(ASKED) ?? "[]",
  ) as number[]
  if ([lng, lat, t].every(Number.isFinite) && t <= Date.now()) {
    askedAt = [lng, lat]
    asked = t
  }
} catch {
  // (Nothing kept: it asks.)
}

/**
 * Who is listening now. (An answer that comes back after the radar was
 * switched off and on again goes to whoever is listening by then.)
 */
let hears: ((at: LngLat, t: number) => void) | null = null

export const xweather: StrikeFeed = (around, strike) => {
  let stopped = false
  hears = strike

  // First, what was seen before (and is still under two hours old).
  trim()
  for (const [lng, lat, t] of seen) strike([lng, lat], t)

  async function ask(at: LngLat) {
    askedAt = at
    asked = Date.now()
    try {
      localStorage.setItem(ASKED, JSON.stringify([at[0], at[1], asked]))
    } catch {
      // (Not kept: it only means one more request after a reload.)
    }
    const query = new URLSearchParams({
      radius: "100km",
      limit: "1000",
      format: "json",
      fields: "loc,ob.timestamp",
      client_id: ID,
      client_secret: SECRET,
    })
    try {
      const response = await fetch(
        `https://data.api.xweather.com/lightning/${at[1].toFixed(2)},${at[0].toFixed(2)}?${query}`,
      )
      const answer = (await response.json()) as Answer
      if (!response.ok || answer.success === false) {
        holdUntil = Date.now() + 600_000
        if (import.meta.env.DEV)
          console.warn("Lightning feed:", answer.error?.description)
        return
      }
      // (None about is an answer too: `response` is then empty.)
      let added = false
      for (const row of Array.isArray(answer.response) ? answer.response : []) {
        const lng = row.loc?.long
        const lat = row.loc?.lat
        const when = row.ob?.timestamp
        if (
          typeof lng !== "number" ||
          typeof lat !== "number" ||
          typeof when !== "number"
        )
          continue
        const one: Seen = [lng, lat, Math.min(when * 1000, Date.now())]
        const key = keyOf(one)
        if (known.has(key)) continue
        known.add(key)
        seen.push(one)
        hears?.([lng, lat], one[2])
        added = true
      }
      if (added) store()
    } catch {
      // (No signal: it is asked for again at the next turn.)
      asked = Date.now() - EVERY + 60_000
    }
  }

  function turn() {
    if (stopped || document.hidden) return
    const now = Date.now()
    if (now < holdUntil) return
    // (Where the farm is isn't known yet: asked at the next turn.)
    const at = around()
    if (!at) return
    const since = now - asked
    const moved = askedAt ? km(askedAt, at) : Infinity
    if (since >= EVERY || (moved > MOVED && since >= 60_000)) ask(at)
  }
  turn()
  const timer = setInterval(turn, 5_000)
  // (Back on screen after a while away: caught up at once.)
  document.addEventListener("visibilitychange", turn)

  return () => {
    stopped = true
    if (hears === strike) hears = null
    clearInterval(timer)
    document.removeEventListener("visibilitychange", turn)
    store()
  }
}
