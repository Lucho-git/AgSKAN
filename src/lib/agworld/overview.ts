// src/lib/agworld/overview.ts
// Every job in a field at a glance: a small drawing of where the machines
// went and the handful of facts worth a card. Pure: the screen brings the
// pieces.
import { boundsOf, ringsOf } from "./coverage"
import { num } from "./format"
import type { Pass, Work } from "./passes"
import type { InputRow, WorkReport } from "./workReport"

export interface Sketch {
  /** The drawing is `size` units square. */
  size: number
  /** SVG path data for the field's outline. */
  field: string
  /** One path a trail, as wide as its implement was on the ground. */
  trails: Array<{ d: string; width: number }>
}

const M_PER_DEG = 111_320
/** Points kept from one trail: more than this cannot be seen at card size. */
const MAX_POINTS = 500

/**
 * A job's trails drawn inside the field's outline, fitted to a square. A
 * trail lifts its pen where it left the field, so a drive out to the gate is
 * not drawn as work.
 */
export function sketchJob(
  boundary: any,
  passes: Array<Pick<Pass, "points" | "width">>,
  size = 200,
  pad = 8,
): Sketch | null {
  const rings = ringsOf(boundary)
  const bounds = boundsOf(rings)
  if (!bounds) return null
  const k = Math.cos((((bounds.south + bounds.north) / 2) * Math.PI) / 180)
  const spanX = Math.max((bounds.east - bounds.west) * k, 1e-9)
  const spanY = Math.max(bounds.north - bounds.south, 1e-9)
  const scale = (size - pad * 2) / Math.max(spanX, spanY)
  // Centred, so a long thin field sits in the middle of its square.
  const offX = (size - spanX * scale) / 2
  const offY = (size - spanY * scale) / 2
  const xy = (p: number[]) =>
    `${(offX + (p[0] - bounds.west) * k * scale).toFixed(1)},${(offY + (bounds.north - p[1]) * scale).toFixed(1)}`

  const trails = passes
    .map((pass) => {
      const step = Math.max(1, Math.ceil(pass.points.length / MAX_POINTS))
      let d = ""
      let run: string[] = []
      let leg: number | null = null
      const end = () => {
        if (run.length > 1) d += "M" + run.join("L")
        run = []
      }
      pass.points.forEach((pt, i) => {
        if (!pt.inField || pt.leg !== leg) end()
        leg = pt.leg
        if (!pt.inField) return
        // Always keep where a run starts, so thinning never loses a short one.
        if (run.length && i % step) return
        run.push(xy(pt.at))
      })
      end()
      return {
        d,
        width: Math.max(0.8, (pass.width * scale) / M_PER_DEG),
      }
    })
    .filter((t) => t.d)

  return {
    size,
    field: rings
      .map((r) => (r.length ? "M" + r.map(xy).join("L") + "Z" : ""))
      .join(""),
    trails,
  }
}

/** What one job's card says. Each line is short enough to read at a glance. */
export interface CardFacts {
  /** Ground covered: "119 ha". */
  ground: string
  /** The share of the field that is: "97%". Null until it is worked out. */
  share: string | null
  /** Machine time, every machine added up: "6.2 h". */
  time: string
  /** "18 km/h", or null when nothing moved. */
  speed: string | null
  /** First names: "Sam, Alex" or "Sam +2". */
  people: string
  /** Null when no weather came. */
  weather: { code: number | null; text: string } | null
}

/** One card. */
export interface OverviewItem {
  id: string
  work: Work
  colour: string
  /** "15 Apr 2026", with " · 2 parts" for a job done in stages. */
  when: string
  sketch: Sketch | null
  facts: CardFacts
  /** What went on, from Agworld. Null leaves the line off the card. */
  inputs: { text: string; title: string } | null
}

/**
 * Inputs with what the job was about first: the seed, then whatever cost the
 * most. A card names only the first, and a wetter is rarely the point.
 */
export function leadFirst<T extends Pick<InputRow, "kind" | "cost">>(
  rows: T[],
): T[] {
  const seed = (r: T) => (r.kind === "seeding" ? 0 : 1)
  return rows
    .map((row, i) => ({ row, i }))
    .sort(
      (a, b) =>
        seed(a.row) - seed(b.row) ||
        (b.row.cost ?? 0) - (a.row.cost ?? 0) ||
        a.i - b.i,
    )
    .map((x) => x.row)
}

/**
 * The inputs line: the first name and how many more. `names` is null while
 * Agworld's record is still being read.
 */
export function inputsLine(names: string[] | null): {
  text: string
  title: string
} {
  if (!names) return { text: "Reading…", title: "" }
  const list = [...new Set(names.filter(Boolean))]
  if (!list.length) return { text: "None listed", title: "" }
  return { text: shortList(list, 1), title: list.join(", ") }
}

export const machineTime = (seconds: number) =>
  seconds < 3600
    ? `${Math.max(1, Math.round(seconds / 60))} min`
    : `${num(seconds / 3600, 1)} h`

/** "Sam, Alex" for two, "Sam +2" for more. */
export function shortList(names: string[], keep = 2): string {
  const list = [...new Set(names.filter(Boolean))]
  if (list.length <= keep) return list.join(", ")
  return `${list[0]} +${list.length - 1}`
}

export function cardFacts(report: WorkReport): CardFacts {
  const g = report.ground
  const share = g ? (g.ofStated ?? g.ofField) : null
  const w = report.weather
  let weather: CardFacts["weather"] = null
  if (w && w.tempMin !== null && w.tempMax !== null) {
    const lo = Math.round(w.tempMin)
    const hi = Math.round(w.tempMax)
    weather = {
      code: w.code,
      text: [
        lo === hi ? `${lo}°` : `${lo}–${hi}°`,
        w.windAvg !== null ? `${w.windFrom} ${Math.round(w.windAvg)} km/h` : "",
        w.rain > 0.05 ? `${num(w.rain, 1)} mm` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    }
  }
  return {
    ground: `${num(g ? g.coveredHa : report.crew.reduce((n, c) => n + c.areaHa, 0), 0)} ha`,
    share: share === null ? null : `${num(Math.min(1, share) * 100, 0)}%`,
    time: machineTime(report.path.seconds),
    speed: report.path.kmh ? `${num(report.path.kmh, 0)} km/h` : null,
    people: shortList(report.crew.map((c) => c.name.split(/\s+/)[0])),
    weather,
  }
}
