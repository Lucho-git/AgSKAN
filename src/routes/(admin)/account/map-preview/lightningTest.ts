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
 * the moment it is switched on: there is no last hour to catch up on.
 */
import type { StrikeFeed } from "./radar"

const HOSTS = ["ws1", "ws7", "ws8"]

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
        const t = typeof data.time === "number" ? data.time / 1e6 : Date.now()
        strike([data.lon, data.lat], Math.min(t, Date.now()))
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
    socket?.close()
    socket = null
  }
}
