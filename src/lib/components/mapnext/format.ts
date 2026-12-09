/** Short, glanceable numbers for the map chrome. */

export const formatDistance = (metres: number) =>
  metres < 1000
    ? `${Math.max(10, Math.round(metres / 10) * 10)} m`
    : `${(metres / 1000).toFixed(metres < 10000 ? 1 : 0)} km`

export const formatHa = (ha: number) =>
  ha < 10 ? ha.toFixed(1) : String(Math.round(ha))

export function formatAgo(t: number, now = Date.now()) {
  const minutes = Math.round((now - t) / 60000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return `${days} day${days === 1 ? "" : "s"} ago`
}

/** How long since, as short as it goes: "5m", "3h", "2d". */
export function formatSince(t: number, now = Date.now()) {
  const minutes = Math.max(1, Math.floor((now - t) / 60000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

/**
 * A machine that isn't moving, for its own bar: "Stopped" while it is still
 * being heard from, "Stopped 3h" for the rest of a day, then "Away 2 days".
 */
export function formatStopped(t: number, now = Date.now()) {
  if (!t) return "Not seen yet"
  const age = now - t
  if (age < 5 * 60_000) return "Stopped"
  if (age < 86_400_000) return `Stopped ${formatSince(t, now)}`
  const days = Math.floor(age / 86_400_000)
  return `Away ${days} day${days === 1 ? "" : "s"}`
}

/**
 * A name as two letters, from its letters and figures only: the first of
 * each of two words ("Ryan Skamp" is RS, "Lachie (Agskan Support)" LA), or
 * the first two of a single one ("Lachie" is LA).
 */
export function initials(name: string) {
  const words = name
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean)
  if (!words.length) return "?"
  return (
    words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0]
  ).toUpperCase()
}
