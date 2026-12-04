/**
 * FOR TESTING ONLY: live lightning from Blitzortung.org, to see how real
 * strikes look and behave on the map before a licensed feed is chosen.
 *
 * Blitzortung is a volunteer network. Its data is for its participants and
 * for non-commercial use, and this is the socket its own map listens to,
 * not an interface it offers to other apps. So this must not go to
 * customers: the page only plugs it in on the dev server, or on a device
 * where the test flag has been set by hand (see the page). Swap it for a
 * commercial feed (the `StrikeFeed` shape in radar.ts) before lightning
 * ships.
 *
 * It is every strike in the world as it is located (a few a second), from
 * the moment it is switched on: the feed has no past to ask for (its own
 * map's look-back isn't open to other sites). So what has come in is kept
 * on this device, two hours of it at most, and put back when the feed is
 * started again: a reload, or the radar switched off and on, doesn't begin
 * from an empty map. It is still only what arrived while a map was open
 * here. A licensed feed gives the past hour or two itself.
 */
import type { StrikeFeed } from "./radar"

const HOSTS = ["ws1", "ws7", "ws8"]

// ── What has been seen, kept on this device ──
const KEPT = "agskan-map-next:lightning-test-strikes"
const TWO_HOURS = 7_200_000
/** Where (lng, lat) and when (ms). */
type Seen = [number, number, number]
let seen: Seen[] = (() => {
  try {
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
function trim() {
  const from = Date.now() - TWO_HOURS
  seen = seen.filter((one) => one[2] > from).slice(-5000)
}
function store() {
  trim()
  try {
    localStorage.setItem(
      KEPT,
      JSON.stringify(
        seen.flatMap(([lng, lat, t]) => [
          Math.round(lng * 1000) / 1000,
          Math.round(lat * 1000) / 1000,
          Math.round(t / 1000),
        ]),
      ),
    )
  } catch {
    // (A full or private store: they simply aren't kept.)
  }
}

/** The feed's messages are squeezed (an LZW of its own); this opens them. */
function unsqueeze(packed: string) {
  const known: Record<number, string> = {}
  const letters = packed.split("")
  let letter = letters[0]
  let last = letter
  const out = [letter]
  let next = 256
  for (let i = 1; i < letters.length; i++) {
    const code = letters[i].charCodeAt(0)
    const piece = code < 256 ? letters[i] : (known[code] ?? last + letter)
    out.push(piece)
    letter = piece.charAt(0)
    known[next++] = last + letter
    last = piece
  }
  return out.join("")
}

export const blitzortung: StrikeFeed = (_around, strike) => {
  let socket: WebSocket | null = null
  let stopped = false
  let again: ReturnType<typeof setTimeout> | undefined
  let turn = 0

  // First, what was seen before (and is still under two hours old).
  trim()
  for (const [lng, lat, t] of seen) strike([lng, lat], t)
  const keeping = setInterval(store, 20_000)

  function open() {
    if (stopped) return
    try {
      socket = new WebSocket(
        `wss://${HOSTS[turn++ % HOSTS.length]}.blitzortung.org/`,
      )
    } catch {
      again = setTimeout(open, 5000)
      return
    }
    const mine = socket
    mine.onopen = () => mine.send('{"a":111}')
    mine.onmessage = (event) => {
      try {
        const data = JSON.parse(unsqueeze(String(event.data))) as {
          time?: number
          lat?: number
          lon?: number
        }
        if (typeof data.lat !== "number" || typeof data.lon !== "number") return
        // (Its clock is in billionths of a second.)
        const t = Math.min(
          typeof data.time === "number" ? data.time / 1e6 : Date.now(),
          Date.now(),
        )
        seen.push([data.lon, data.lat, t])
        strike([data.lon, data.lat], t)
      } catch {
        // (A message that isn't a strike: let it go by.)
      }
    }
    // Dropped: the next of its servers is tried.
    mine.onclose = () => {
      if (!stopped) again = setTimeout(open, 4000)
    }
  }
  open()

  return () => {
    stopped = true
    clearTimeout(again)
    clearInterval(keeping)
    store()
    socket?.close()
    socket = null
  }
}
