// src/lib/agworld/weather.ts
// The weather while a job was done, hour by hour. Same source as the field
// input report (Open-Meteo: the ERA5 archive, else its past forecasts), asked
// for in UTC so the hours line up with trail times wherever the screen is.
import type { Pass } from "./passes"

export interface Hour {
  /** Start of the hour, epoch ms. */
  t: number
  /** WMO weather code. */
  code: number | null
  temp: number | null
  humidity: number | null
  /** Rain in the hour, mm. */
  rain: number | null
  /** Wind at 10 m, km/h, and where it blows from. */
  wind: number | null
  windDeg: number | null
  gust: number | null
  /** Dry bulb less wet bulb, °C: what spraying guides go by. */
  deltaT: number | null
}

const HOUR = 3_600_000
const FIELDS =
  "temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m"

/** Wet bulb temperature from air temperature and humidity (Stull, 2011). */
export function wetBulb(temp: number, humidity: number): number {
  const rh = Math.min(100, Math.max(1, humidity))
  return (
    temp * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) +
    Math.atan(temp + rh) -
    Math.atan(rh - 1.676331) +
    0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) -
    4.686035
  )
}

export function deltaT(
  temp: number | null,
  humidity: number | null,
): number | null {
  if (temp === null || humidity === null) return null
  return Math.max(0, Math.round((temp - wetBulb(temp, humidity)) * 10) / 10)
}

const val = (list: any, i: number): number | null =>
  typeof list?.[i] === "number" && Number.isFinite(list[i]) ? list[i] : null

/** Open-Meteo's hourly block (asked for with timeformat=unixtime) as hours. */
export function parseHourly(hourly: any): Hour[] {
  const times: unknown[] = hourly?.time ?? []
  const out: Hour[] = []
  times.forEach((sec, i) => {
    if (typeof sec !== "number") return
    const temp = val(hourly.temperature_2m, i)
    const humidity = val(hourly.relative_humidity_2m, i)
    if (temp === null && val(hourly.weather_code, i) === null) return
    out.push({
      t: sec * 1000,
      code: val(hourly.weather_code, i),
      temp,
      humidity,
      rain: val(hourly.precipitation, i),
      wind: val(hourly.wind_speed_10m, i),
      windDeg: val(hourly.wind_direction_10m, i),
      gust: val(hourly.wind_gusts_10m, i),
      deltaT: deltaT(temp, humidity),
    })
  })
  return out
}

/** The hours in which any of these passes was moving inside the field. */
export function workedHours(passes: Pass[]): number[] {
  const hours = new Set<number>()
  for (const p of passes)
    for (const pt of p.points)
      if (pt.inField) hours.add(Math.floor(pt.t / HOUR) * HOUR)
  return [...hours].sort((a, b) => a - b)
}

/** Keep the hours that were worked. */
export function pickHours(all: Hour[], worked: number[]): Hour[] {
  const want = new Set(worked)
  return all.filter((h) => want.has(h.t))
}

/** The hour a moment falls in. */
export function hourAt(hours: Hour[], t: number): Hour | null {
  const start = Math.floor(t / HOUR) * HOUR
  return hours.find((h) => h.t === start) ?? null
}

export interface WeatherSummary {
  /** The code to draw: the worst seen, since rain matters more than sun. */
  code: number | null
  tempMin: number | null
  tempMax: number | null
  windAvg: number | null
  gustMax: number | null
  /** The compass point the wind mostly came from. */
  windFrom: string
  rain: number
  humidityAvg: number | null
  deltaTMin: number | null
  deltaTMax: number | null
}

const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
export function compass(deg: number | null): string {
  if (deg === null) return ""
  return DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]
}

/** How much a weather code matters when picking one for several hours. */
const weight = (code: number) =>
  code >= 95 ? 6 : code >= 61 ? 5 : code >= 51 ? 4 : code >= 45 ? 3 : code

export function summarise(hours: Hour[]): WeatherSummary | null {
  if (!hours.length) return null
  const nums = (pick: (h: Hour) => number | null) =>
    hours.map(pick).filter((n): n is number => n !== null)
  const avg = (list: number[]) =>
    list.length ? list.reduce((a, b) => a + b, 0) / list.length : null
  const min = (list: number[]) => (list.length ? Math.min(...list) : null)
  const max = (list: number[]) => (list.length ? Math.max(...list) : null)
  const codes = nums((h) => h.code)
  const from = new Map<string, number>()
  for (const h of hours) {
    const c = compass(h.windDeg)
    if (c) from.set(c, (from.get(c) ?? 0) + (h.wind ?? 1))
  }
  const temps = nums((h) => h.temp)
  const dts = nums((h) => h.deltaT)
  return {
    code: codes.length
      ? codes.reduce((a, b) => (weight(b) > weight(a) ? b : a))
      : null,
    tempMin: min(temps),
    tempMax: max(temps),
    windAvg: avg(nums((h) => h.wind)),
    gustMax: max(nums((h) => h.gust)),
    windFrom: [...from].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "",
    rain: nums((h) => h.rain).reduce((a, b) => a + b, 0),
    humidityAvg: avg(nums((h) => h.humidity)),
    deltaTMin: min(dts),
    deltaTMax: max(dts),
  }
}

/** Spraying guides: Delta T of 2 to 8 is the window, 8 to 10 is marginal. */
export function deltaTBand(dt: number | null): "good" | "edge" | "out" | null {
  if (dt === null) return null
  if (dt >= 2 && dt <= 8) return "good"
  if (dt > 8 && dt <= 10) return "edge"
  return "out"
}

export interface WeatherLoad {
  hours: Hour[]
  source: string
  error: string | null
}

const day = (t: number) => new Date(t).toISOString().slice(0, 10)
const cache = new Map<string, Promise<WeatherLoad>>()

/**
 * Hourly weather at a place between two moments. The place is rounded to
 * about a kilometre: weather models are no finer, and nothing sharper than
 * that leaves the app.
 */
export function loadHourly(
  at: [number, number],
  from: number,
  to: number,
  fetchFn: typeof fetch = fetch,
): Promise<WeatherLoad> {
  const lng = at[0].toFixed(2)
  const lat = at[1].toFixed(2)
  const query = `latitude=${lat}&longitude=${lng}&start_date=${day(from - HOUR)}&end_date=${day(to + HOUR)}&timezone=GMT&timeformat=unixtime&hourly=${FIELDS}`
  let hit = cache.get(query)
  if (!hit) {
    hit = ask(query, from, to, fetchFn)
    cache.set(query, hit)
    hit.then((res) => res.error && cache.delete(query))
  }
  return hit
}

async function ask(
  query: string,
  from: number,
  to: number,
  fetchFn: typeof fetch,
): Promise<WeatherLoad> {
  const sources: Array<[string, string]> = [
    ["Open-Meteo · ERA5", "https://archive-api.open-meteo.com/v1/archive"],
    [
      "Open-Meteo · past forecast",
      "https://historical-forecast-api.open-meteo.com/v1/forecast",
    ],
  ]
  for (const [source, url] of sources) {
    try {
      const res = await fetchFn(`${url}?${query}`)
      if (!res.ok) continue
      const hours = parseHourly((await res.json())?.hourly)
      // The archive runs a few days behind: its newest hours come back empty.
      if (hours.some((h) => h.t >= from - HOUR && h.t <= to && h.temp !== null))
        return { hours, source, error: null }
    } catch {
      // Try the next source.
    }
  }
  return { hours: [], source: "", error: "No weather came back" }
}
