/**
 * The Weather tool's data and its rules of thumb.
 *
 * Where the numbers come from:
 *  - The forecast is Open-Meteo's (the service the current viewer's weather
 *    menu already uses), asked for once per place and kept for ten minutes.
 *    One address and one optional key (`OPEN_METEO`) so moving to their paid
 *    plan is a one-line change: the free address is for non-commercial use.
 *  - The radar is RainViewer's: the last two hours of rain radar in
 *    ten-minute steps. It has no forecast frames and is coarse (it stops at
 *    zoom 7), and its free terms are personal or educational use, so a
 *    commercial release needs their say-so first.
 *  - Lightning: there is no strike feed for Australia that a paid app may
 *    use for free, so what is shown is the forecast's storm risk. The map
 *    layer for real strikes is built (see weatherLayers.ts) and takes a
 *    licensed feed when there is one.
 *
 * Where the rules come from:
 *  - Delta T is the dry bulb less the WET bulb (not less the dew point,
 *    which reads about twice as high). GRDC: spray with Delta T between 2
 *    and 8, with caution below 2 or above 10, and not above 12.
 *  - Wind for spraying: labels ask for 3 to 20 km/h; GRDC prefers under 15.
 *  - Surface inversions are likely most nights, from an hour or two before
 *    sunset until an hour after sunrise, unless the wind stays above
 *    11 km/h.
 *  - Fire danger is the McArthur grassland index (Purton's form, 4.5 t/ha,
 *    fully cured). It is a guide only: bans are called by the shire on the
 *    official Fire Behaviour Index, which can't be worked out from this.
 *  - Frost: GRDC and DPIRD say to check crops when the screen temperature
 *    falls below 2 degrees.
 */
import type { LngLat } from "$lib/components/mapnext/geo"
import type { RadarFrame } from "./weatherLayers"

const OPEN_METEO = {
  host: "https://api.open-meteo.com",
  /** A commercial key, when there is one (then the host is customer-api). */
  key: "",
}

export type Hour = {
  /** ms since 1970. */
  t: number
  temp: number
  humidity: number
  /** Dry bulb less wet bulb. */
  deltaT: number
  /** km/h at 10 m. */
  wind: number
  gust: number
  /** Degrees the wind comes from. */
  windFrom: number
  /** mm in the hour. */
  rain: number
  /** Chance of rain, 0 to 100, when the forecast gives one. */
  chance: number | null
  code: number
  cape: number
  day: boolean
}

export type Day = {
  t: number
  code: number
  min: number
  max: number
  rain: number
  chance: number | null
  wind: number
  gust: number
  windFrom: number
  sunrise: number
  sunset: number
}

export type Forecast = {
  at: LngLat
  /** When it was fetched (ms). */
  fetched: number
  /** Seconds the place is ahead of UTC, for writing its hours. */
  offset: number
  now: Hour
  hours: Hour[]
  days: Day[]
}

/**
 * Wet bulb temperature from temperature and humidity (Stull 2011): good to
 * about a third of a degree between 5 and 99% humidity.
 */
export function wetBulb(temp: number, humidity: number) {
  const rh = Math.max(1, Math.min(100, humidity))
  return (
    temp * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) +
    Math.atan(temp + rh) -
    Math.atan(rh - 1.676331) +
    0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) -
    4.686035
  )
}
export const deltaT = (temp: number, humidity: number) =>
  Math.max(0, temp - wetBulb(temp, humidity))

/** McArthur grassland fire danger (Purton 1982), 4.5 t/ha, fully cured. */
export function grassFireDanger(temp: number, humidity: number, wind: number) {
  return Math.exp(
    0.0217 +
      0.02764 * temp -
      0.2205 * Math.sqrt(Math.max(0, humidity)) +
      0.6422 * Math.sqrt(Math.max(0, wind)),
  )
}

const cache = new Map<string, Forecast>()
const TEN_MINUTES = 600_000

/** The forecast for a place (to about a kilometre), fetched at most every ten minutes. */
export async function loadForecast(at: LngLat): Promise<Forecast> {
  // (Two decimal places: near enough for weather, and no finer than it
  // needs to be about where the farm is.)
  const lat = at[1].toFixed(2)
  const lng = at[0].toFixed(2)
  const key = `${lat},${lng}`
  const kept = cache.get(key)
  if (kept && Date.now() - kept.fetched < TEN_MINUTES) return kept
  const hourly =
    "temperature_2m,relative_humidity_2m,precipitation,precipitation_probability,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cape,is_day"
  const url =
    `${OPEN_METEO.host}/v1/forecast?latitude=${lat}&longitude=${lng}` +
    `&current=${hourly.replace(",precipitation_probability", "")}` +
    `&hourly=${hourly}` +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,sunrise,sunset" +
    "&forecast_days=7&timezone=auto&timeformat=unixtime" +
    (OPEN_METEO.key ? `&apikey=${OPEN_METEO.key}` : "")
  const response = await fetch(url)
  if (!response.ok)
    throw new Error(`The forecast didn't come (${response.status})`)
  const data = await response.json()
  const num = (value: unknown, otherwise = 0) =>
    typeof value === "number" && Number.isFinite(value) ? value : otherwise
  const hourOf = (from: Record<string, unknown[]>, i: number): Hour => {
    const temp = num(from.temperature_2m[i])
    const humidity = num(from.relative_humidity_2m[i], 50)
    return {
      t: num(from.time[i]) * 1000,
      temp,
      humidity,
      deltaT: deltaT(temp, humidity),
      wind: num(from.wind_speed_10m[i]),
      gust: num(from.wind_gusts_10m[i]),
      windFrom: num(from.wind_direction_10m[i]),
      rain: num(from.precipitation[i]),
      chance:
        typeof from.precipitation_probability?.[i] === "number"
          ? (from.precipitation_probability[i] as number)
          : null,
      code: num(from.weather_code[i], 3),
      cape: num(from.cape?.[i]),
      day: num(from.is_day?.[i], 1) === 1,
    }
  }
  const one = Object.fromEntries(
    Object.entries(data.current as Record<string, unknown>).map(
      ([name, value]) => [name, [value]],
    ),
  ) as Record<string, unknown[]>
  const now = hourOf(one, 0)
  const all = (data.hourly.time as number[]).map((_, i) =>
    hourOf(data.hourly, i),
  )
  // From this hour on (the list starts at midnight).
  const from = Math.max(
    0,
    all.findIndex((hour) => hour.t + 3_600_000 > Date.now()),
  )
  const d = data.daily as Record<string, unknown[]>
  const forecast: Forecast = {
    at: [Number(lng), Number(lat)],
    fetched: Date.now(),
    offset: num(data.utc_offset_seconds),
    now,
    hours: all.slice(from),
    days: (d.time as number[]).map((time, i) => ({
      t: time * 1000,
      code: num(d.weather_code[i], 3),
      min: num(d.temperature_2m_min[i]),
      max: num(d.temperature_2m_max[i]),
      rain: num(d.precipitation_sum[i]),
      chance:
        typeof d.precipitation_probability_max?.[i] === "number"
          ? (d.precipitation_probability_max[i] as number)
          : null,
      wind: num(d.wind_speed_10m_max[i]),
      gust: num(d.wind_gusts_10m_max[i]),
      windFrom: num(d.wind_direction_10m_dominant[i]),
      sunrise: num(d.sunrise[i]) * 1000,
      sunset: num(d.sunset[i]) * 1000,
    })),
  }
  cache.set(key, forecast)
  return forecast
}

// ── Working conditions ──────────────────────────────────────────────────

export type Grade = "good" | "care" | "stop"
export type Verdict = {
  grade: Grade
  /** One or two words: "Good", "Too windy". */
  word: string
  /** What is holding it back, in a few words (or why it is good). */
  why: string
}

/** Is a surface inversion likely at this hour? (Night, and not much wind.) */
function inversionLikely(hour: Hour, days: Day[]) {
  if (hour.wind > 11) return false
  const day = days.find((d) => hour.t >= d.t && hour.t < d.t + 86_400_000)
  if (!day) return !hour.day
  // From an hour and a half before sunset to an hour after sunrise.
  return hour.t < day.sunrise + 3_600_000 || hour.t > day.sunset - 5_400_000
}

/** Spraying at this hour. `soon` is the rain due in the hour or two after. */
export function sprayAt(hour: Hour, days: Day[], soon = 0): Verdict {
  const dt = hour.deltaT
  if (hour.rain >= 0.2)
    return { grade: "stop", word: "Raining", why: "Rain now" }
  if (hour.wind > 20)
    return {
      grade: "stop",
      word: "Too windy",
      why: `${Math.round(hour.wind)} km/h`,
    }
  if (hour.wind < 3)
    return { grade: "stop", word: "Too calm", why: "Under 3 km/h: drift risk" }
  if (inversionLikely(hour, days))
    return { grade: "stop", word: "Inversion risk", why: "Night, light wind" }
  if (dt > 10)
    return { grade: "stop", word: "Too dry", why: `Delta T ${dt.toFixed(1)}` }
  if (soon >= 0.5)
    return { grade: "care", word: "Rain coming", why: "Rain within 2 h" }
  if (dt > 8)
    return {
      grade: "care",
      word: "Getting dry",
      why: `Delta T ${dt.toFixed(1)}`,
    }
  if (dt < 2)
    return {
      grade: "care",
      word: "Very humid",
      why: `Delta T ${dt.toFixed(1)}`,
    }
  if (hour.wind > 15)
    return {
      grade: "care",
      word: "Breezy",
      why: `${Math.round(hour.wind)} km/h`,
    }
  return {
    grade: "good",
    word: "Good",
    why: `Delta T ${dt.toFixed(1)} · ${Math.round(hour.wind)} km/h`,
  }
}

/** Every hour's spraying verdict, each knowing the rain due just after it. */
export function sprayHours(forecast: Forecast, count = 48): Verdict[] {
  const hours = forecast.hours.slice(0, count)
  return hours.map((hour, i) =>
    sprayAt(
      hour,
      forecast.days,
      (forecast.hours[i + 1]?.rain ?? 0) + (forecast.hours[i + 2]?.rain ?? 0),
    ),
  )
}

/**
 * Harvesting at this hour. Rain stops it; so does fire weather (the old
 * grassland index at which bans were called was 35). Damp air makes grain
 * tough: there is no published figure for that, so 75% humidity is a rule
 * of thumb and is said as a likelihood.
 */
export function harvestAt(hour: Hour): Verdict {
  const fire = grassFireDanger(hour.temp, hour.humidity, hour.wind)
  if (hour.rain >= 0.2)
    return { grade: "stop", word: "Raining", why: "Rain now" }
  if (fire >= 35)
    return {
      grade: "stop",
      word: "Fire danger",
      why: `Index ${Math.round(fire)}: check for a ban`,
    }
  if (hour.humidity >= 75)
    return {
      grade: "care",
      word: "Damp",
      why: `Humidity ${Math.round(hour.humidity)}%: grain likely tough`,
    }
  if (fire >= 20)
    return {
      grade: "care",
      word: "Fire risk",
      why: `Index ${Math.round(fire)}, watch for a ban`,
    }
  return {
    grade: "good",
    word: "Good",
    why: `Humidity ${Math.round(hour.humidity)}% · ${Math.round(hour.wind)} km/h`,
  }
}

/** Seeding at this hour: it is rain that gets in the way. */
export function seedAt(hour: Hour): Verdict {
  if (hour.rain >= 2)
    return { grade: "stop", word: "Raining", why: "Heavy rain" }
  if (hour.rain >= 0.2)
    return { grade: "care", word: "Showers", why: "Rain now" }
  return {
    grade: "good",
    word: "Good",
    why: `${Math.round(hour.temp)}° · ${Math.round(hour.wind)} km/h`,
  }
}

export type Focus = "spray" | "harvest" | "seed"
export const JOBS: { key: Focus; label: string }[] = [
  { key: "harvest", label: "Harvest" },
  { key: "spray", label: "Spraying" },
  { key: "seed", label: "Seeding" },
]

/** The verdict for a job at each of the hours ahead. */
export function jobHours(
  forecast: Forecast,
  job: Focus,
  count = 48,
): Verdict[] {
  if (job === "spray") return sprayHours(forecast, count)
  return forecast.hours
    .slice(0, count)
    .map((hour) => (job === "harvest" ? harvestAt(hour) : seedAt(hour)))
}

/** The verdict for a job right now. */
export function jobNow(forecast: Forecast, job: Focus): Verdict {
  if (job === "harvest") return harvestAt(forecast.now)
  if (job === "seed") return seedAt(forecast.now)
  return sprayAt(forecast.now, forecast.days, forecast.hours[1]?.rain ?? 0)
}

/**
 * The next good stretch for a job (at least two hours of it) in the hours
 * ahead, or the one running now.
 */
export function jobWindow(forecast: Forecast, job: Focus, count = 48) {
  const verdicts = jobHours(forecast, job, count)
  for (let i = 0; i < verdicts.length; i++) {
    if (verdicts[i].grade !== "good") continue
    let end = i
    while (end + 1 < verdicts.length && verdicts[end + 1].grade === "good")
      end++
    if (end - i + 1 >= 2 || i === 0)
      return {
        from: forecast.hours[i].t,
        to: forecast.hours[end].t + 3_600_000,
        now: i === 0,
      }
    i = end
  }
  return null
}

/** Fire danger now and its worst in the rest of today. */
export function fireToday(forecast: Forecast) {
  const index = (hour: Hour) =>
    grassFireDanger(hour.temp, hour.humidity, hour.wind)
  const now = index(forecast.now)
  const today = forecast.hours.filter(
    (hour) => hour.t < forecast.now.t + 18 * 3_600_000,
  )
  let worst = forecast.now
  for (const hour of today) if (index(hour) > index(worst)) worst = hour
  const peak = index(worst)
  // (35 was the grassland index at which harvest bans used to be called.)
  const grade: Grade = peak >= 35 ? "stop" : peak >= 20 ? "care" : "good"
  return {
    grade,
    now: Math.round(now),
    peak: Math.round(peak),
    at: worst.t,
    word: peak >= 35 ? "Extreme" : peak >= 20 ? "High" : "Lower",
  }
}

/** The coldest hour in the next two nights, when it is cold enough to matter. */
export function frostAhead(forecast: Forecast) {
  let coldest: Hour | null = null
  for (const hour of forecast.hours.slice(0, 48))
    if (!coldest || hour.temp < coldest.temp) coldest = hour
  return coldest && coldest.temp <= 2 ? coldest : null
}

/** When rain next starts (0.2 mm or more in an hour), and how much that spell brings. */
export function nextRain(forecast: Forecast, count = 48) {
  const hours = forecast.hours.slice(0, count)
  const start = hours.findIndex((hour) => hour.rain >= 0.2)
  if (start < 0) return null
  let total = 0
  let end = start
  // (A dry hour in the middle of it doesn't end the spell.)
  for (let i = start; i < hours.length; i++) {
    if (hours[i].rain >= 0.2) end = i
    else if (i - end > 2) break
    total += hours[i].rain
  }
  return {
    from: hours[start].t,
    to: hours[end].t + 3_600_000,
    mm: total,
    now: start === 0,
  }
}

/**
 * Thunderstorms in the forecast for the next day: forecast outright (the
 * weather code says so), or possible (plenty of energy in the air and a
 * fair chance of rain). Not a strike count: the forecast's own view.
 */
export function stormAhead(forecast: Forecast) {
  const hours = forecast.hours.slice(0, 24)
  const sure = hours.find((hour) => hour.code >= 95)
  if (sure) return { t: sure.t, sure: true }
  const maybe = hours.find(
    (hour) => hour.cape >= 1000 && (hour.chance ?? 0) >= 30,
  )
  return maybe ? { t: maybe.t, sure: false } : null
}

/**
 * What the weather is being looked at for: the job on the map says, when
 * its name does ("Harvest 26", "Summer spraying"); otherwise the time of
 * year does, for the half of the world the farm is in.
 */
export function focusFor(
  operation: string,
  at: LngLat,
  now = new Date(),
): Focus {
  const name = operation.toLowerCase()
  if (/harvest|header|swath|strip|reap/.test(name)) return "harvest"
  if (/seed|sow|plant|drill/.test(name)) return "seed"
  if (/spray|boom|chem|fung|herb|knock|desicc/.test(name)) return "spray"
  // Months into the farming year: the south's starts in January.
  const month = (now.getMonth() + (at[1] > 0 ? 6 : 0)) % 12
  if (month >= 9 || month === 0) return "harvest"
  if (month >= 3 && month <= 5) return "seed"
  return "spray"
}

// ── Radar ───────────────────────────────────────────────────────────────

export type Radar = {
  frames: RadarFrame[]
  maxzoom: number
  attribution: string
}

/** The last two hours of rain radar, as map tiles. */
export async function loadRadar(): Promise<Radar> {
  const response = await fetch(
    "https://api.rainviewer.com/public/weather-maps.json",
  )
  if (!response.ok)
    throw new Error(`The radar didn't come (${response.status})`)
  const data = (await response.json()) as {
    host: string
    radar?: {
      past?: { time: number; path: string }[]
      nowcast?: { time: number; path: string }[]
    }
  }
  // 256px tiles, the one colour scheme there is (2), smoothed, snow shown.
  const tiles = (path: string) =>
    `${data.host}${path}/256/{z}/{x}/{y}/2/1_1.png`
  return {
    frames: [
      ...(data.radar?.past ?? []).map((frame) => ({
        time: frame.time,
        tiles: tiles(frame.path),
      })),
      ...(data.radar?.nowcast ?? []).map((frame) => ({
        time: frame.time,
        tiles: tiles(frame.path),
        nowcast: true,
      })),
    ],
    maxzoom: 7,
    attribution:
      '<a href="https://www.rainviewer.com/" target="_blank" rel="noopener">Weather data by RainViewer</a>',
  }
}

// ── Writing it ──────────────────────────────────────────────────────────

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
/** "SW" for a wind from 225 degrees. */
export const compass = (degrees: number) =>
  COMPASS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8]

/** A time at the forecast's own place: "3 pm", "10:30 am". */
export function clockAt(t: number, offset: number, minutes = false) {
  const local = new Date(t + offset * 1000)
  const h = local.getUTCHours()
  const m = local.getUTCMinutes()
  const hour = h % 12 || 12
  return `${hour}${minutes || m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
/** "Today", "Tomorrow" or the day's name, at the forecast's own place. */
export function dayAt(t: number, offset: number, now = Date.now()) {
  const day = (ms: number) => Math.floor((ms + offset * 1000) / 86_400_000)
  const ahead = day(t) - day(now)
  if (ahead === 0) return "Today"
  if (ahead === 1) return "Tomorrow"
  return DAYS[new Date(t + offset * 1000).getUTCDay()]
}

/** "now", "at 3 pm", "tomorrow 6 am". */
export function whenAt(t: number, offset: number, now = Date.now()) {
  if (t <= now + 1_800_000) return "now"
  const day = dayAt(t, offset, now)
  const clock = clockAt(t, offset)
  return day === "Today" ? `at ${clock}` : `${day.toLowerCase()} ${clock}`
}

// ── A stand-in storm ────────────────────────────────────────────────────
// Until there is live rain and lightning fine enough to lay over a farm,
// this is what the radar shows: a made-up line of storms that comes in
// from the west, passes over the place and moves off, an hour either side
// of now. It is the same every time, so it can be judged as a picture.

export type RainCell = {
  at: LngLat
  /** How far out the rain reaches, km. */
  km: number
  /** How heavy: 0 (drizzle) to 1 (a downpour). */
  level: number
}
export type StormStrike = {
  at: LngLat
  /** Minutes since it hit. */
  age: number
  /** 0 to 1 through the moment of the flash; 1 once it has faded. */
  flash: number
}

/** Minutes either side of now that the stand-in storm runs for. */
export const STORM_SPAN = 60

/**
 * A stand-in storm sized to what the map is showing: `span` is how many
 * kilometres the view is across, and the storm is a few of those long, so
 * it reads the same at any zoom it is opened at.
 */
export function sampleStorm(centre: LngLat, span = 3) {
  let seed = 11
  const random = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  // One unit: a third of the view.
  const u = Math.max(0.2, span / 3)
  const lat = (centre[1] * Math.PI) / 180
  const place = (east: number, north: number): LngLat => [
    centre[0] + (east * u) / (111.32 * Math.cos(lat)),
    centre[1] + (north * u) / 110.54,
  ]
  // The line of storms: where it is (units east of the middle) at a minute.
  // It creeps east so that it is coming in for the first part of the loop,
  // overhead for the middle of it and clearing at the end.
  const lineAt = (minute: number) => -4.8 + (minute + STORM_SPAN) * 0.06
  const cells = Array.from({ length: 14 }, () => ({
    along: (random() - 0.5) * 9,
    across: (random() - 0.5) * 4,
    size: 0.7 + random() * 1.1,
    level: 0.3 + random() * 0.7,
    beat: random() * Math.PI * 2,
  }))
  const strikes = Array.from({ length: 320 }, () => {
    const cell = cells[Math.floor(random() * cells.length)]
    const minute = -STORM_SPAN + 6 + random() * (STORM_SPAN * 2 - 12)
    return {
      minute,
      east: lineAt(minute) + cell.across + (random() - 0.5) * 1.6,
      // (Drawn in towards the middle of the line, where the map is looking.)
      north: cell.along * 0.5 + (random() - 0.5) * 1.6,
    }
  }).sort((a, b) => a.minute - b.minute)
  return {
    /** The rain as it stands at a minute (0 is now). */
    rain(minute: number): RainCell[] {
      return cells.map((cell) => ({
        // (The line leans a little, and each cell breathes.)
        at: place(lineAt(minute) + cell.across + cell.along * 0.18, cell.along),
        km: cell.size * u * (1 + 0.12 * Math.sin(minute / 7 + cell.beat)),
        level: Math.max(
          0.15,
          Math.min(
            1,
            cell.level * (1 + 0.25 * Math.sin(minute / 9 + cell.beat)),
          ),
        ),
      }))
    },
    /** The strikes of the hour up to a minute, each with its age. */
    strikes(minute: number): StormStrike[] {
      return strikes
        .filter(
          (strike) => strike.minute <= minute && minute - strike.minute <= 60,
        )
        .map((strike) => ({
          at: place(strike.east, strike.north),
          age: minute - strike.minute,
          flash: Math.min(1, (minute - strike.minute) / 1.2),
        }))
    },
  }
}
