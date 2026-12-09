// src/lib/agworld/workReport.ts
// One job in one field, as a report of the work done: who, with what, how
// far, how much ground, in what weather. Pure: the screen brings the pieces.
import { num, scalar } from "./format"
import type { JobGround, Survey } from "./ground"
import { metres, who, type FieldJob, type Pass, type Work } from "./passes"
import {
  pickHours,
  summarise,
  workedHours,
  type Hour,
  type WeatherSummary,
} from "./weather"

export interface Crew {
  /** The machine and driver this row is. */
  id: string
  /** Trails joined into this row. */
  trails: number
  name: string
  /** False when the name is the device's, not a driver someone chose. */
  recorded: boolean
  /** The machine drawing's key, for a label. */
  art: string
  width: number
  colour: string | null
  start: number
  end: number
  /** Seconds moving in the field. */
  seconds: number
  metres: number
  /** Width times distance. */
  areaHa: number
  kmh: number | null
  /** Separate visits to the field. */
  visits: number
}

export interface PathFacts {
  metres: number
  /** Seconds moving in the field, all machines added up. */
  seconds: number
  /** First in to last out. */
  spanSeconds: number
  kmh: number | null
  topKmh: number | null
  trails: number
  visits: number
  /** GPS points inside the field. */
  points: number
  /** Hectares an hour of machine time, on ground covered. */
  haPerHour: number | null
}

export interface GroundFacts {
  fieldHa: number
  coveredHa: number
  /** Share of the boundary's area this job covered, 0..1. */
  ofField: number
  overlapHa: number
  /** Share of the covered ground that was gone over more than once. */
  overlapShare: number
  appliedHa: number
  missedHa: number
  outsideHa: number
  /** The area on the field's own record, which may leave out unfarmed ground. */
  statedHa: number | null
  /** Share of that area this job covered. */
  ofStated: number | null
  /** Ground some job has worked in the period: null with too little to go on. */
  workedHa: number | null
  neverHa: number | null
  /** Share of the worked ground this job covered. */
  ofWorked: number | null
  /** Jobs the worked ground rests on. */
  basis: number
}

export interface WorkReport {
  id: string
  work: Work
  guessed: boolean
  start: number
  end: number
  operations: string[]
  crew: Crew[]
  path: PathFacts
  ground: GroundFacts | null
  /** The hours someone was working, with their weather where known. */
  hours: Hour[]
  weather: WeatherSummary | null
  weatherSource: string
}

/** A bigger unit once the number gets long: 5,361 g reads better as 5.4 kg. */
const BIGGER: Record<string, [string, number]> = {
  g: ["kg", 1000],
  kg: ["t", 1000],
  ml: ["L", 1000],
}

/**
 * How much of an input a rate comes to over an area: "30 g/ha" over 178.7 ha
 * is "5.4 kg". Null when the rate is not per hectare (a mix rate such as
 * L/100L says nothing about ground).
 */
export function inputAmount(rate: unknown, ha: number | null): string | null {
  const per = scalar(rate)
  const units = (rate as any)?.units
  if (!per || !ha || typeof units !== "string" || !/\/ha$/i.test(units))
    return null
  let unit = units.slice(0, -3)
  let amount = per * ha
  const up = BIGGER[unit.toLowerCase()]
  if (up && amount >= up[1]) {
    amount /= up[1]
    unit = up[0]
  }
  return `${num(amount, amount < 10 ? 2 : amount < 1000 ? 1 : 0)} ${unit}`
}

/** The fastest a pass went between two fixes inside the field, km/h. */
function top(pass: Pass): number | null {
  let best = 0
  const pts = pass.points
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const secs = (b.t - a.t) / 1000
    // Short hops between fixes give silly speeds.
    if (a.leg !== b.leg || !a.inField || !b.inField || secs < 2) continue
    const v = (metres(a.at, b.at) / secs) * 3.6
    if (v > best && v < 60) best = v
  }
  return best || null
}

function crewOf(p: Pass): Crew {
  return {
    id: `${p.vehicleId}|${who(p)}`,
    trails: 1,
    name: who(p),
    recorded: p.operatorRecorded,
    art: p.art,
    width: p.width,
    colour: p.colour,
    start: p.start,
    end: p.end,
    seconds: p.secondsIn,
    metres: p.metresIn,
    areaHa: p.areaHa,
    kmh: p.secondsIn > 0 ? (p.metresIn / p.secondsIn) * 3.6 : null,
    visits: p.legs,
  }
}

/** One row for each machine and driver, however many trails they made. */
function crew(passes: Pass[]): Crew[] {
  const rows = new Map<string, Crew>()
  for (const p of passes) {
    const one = crewOf(p)
    const row = rows.get(one.id)
    if (!row) {
      rows.set(one.id, one)
      continue
    }
    row.trails++
    row.start = Math.min(row.start, one.start)
    row.end = Math.max(row.end, one.end)
    row.seconds += one.seconds
    row.metres += one.metres
    row.areaHa += one.areaHa
    row.visits += one.visits
    row.kmh = row.seconds > 0 ? (row.metres / row.seconds) * 3.6 : null
  }
  return [...rows.values()].sort((a, b) => a.start - b.start)
}

export function groundFacts(
  s: Survey,
  g: JobGround,
  statedHa: number | null = null,
): GroundFacts {
  const enough = s.basis >= 2 && s.workedHa > 0
  const stated = statedHa && statedHa > 0 ? statedHa : null
  return {
    statedHa: stated,
    ofStated: stated ? Math.min(1, g.coveredHa / stated) : null,
    fieldHa: s.fieldHa,
    coveredHa: g.coveredHa,
    ofField: s.fieldHa > 0 ? g.coveredHa / s.fieldHa : 0,
    overlapHa: g.overlapHa,
    overlapShare: g.coveredHa > 0 ? g.overlapHa / g.coveredHa : 0,
    appliedHa: g.appliedHa,
    missedHa: g.missedHa,
    outsideHa: g.outsideHa,
    workedHa: enough ? s.workedHa : null,
    neverHa: enough ? s.neverHa : null,
    ofWorked: enough ? Math.min(1, g.coveredHa / s.workedHa) : null,
    basis: s.basis,
  }
}

export function buildReport(
  job: FieldJob,
  s: Survey | null,
  weather: { hours: Hour[]; source: string } | null,
  statedHa: number | null = null,
): WorkReport {
  const ground = s?.byJob.get(job.id)
  const facts = s && ground ? groundFacts(s, ground, statedHa) : null
  const hours = weather ? pickHours(weather.hours, workedHours(job.passes)) : []
  const tops = job.passes.map(top).filter((v): v is number => v !== null)
  return {
    id: job.id,
    work: job.work,
    guessed: job.guessed,
    start: job.start,
    end: job.end,
    operations: [...new Set(job.passes.map((p) => p.operation))],
    crew: crew(job.passes),
    path: {
      metres: job.metres,
      seconds: job.seconds,
      spanSeconds: (job.end - job.start) / 1000,
      kmh: job.seconds > 0 ? (job.metres / job.seconds) * 3.6 : null,
      topKmh: tops.length ? Math.max(...tops) : null,
      trails: job.passes.length,
      visits: job.passes.reduce((n, p) => n + p.legs, 0),
      points: job.passes.reduce(
        (n, p) => n + p.points.filter((pt) => pt.inField).length,
        0,
      ),
      haPerHour:
        job.seconds > 0
          ? (facts?.coveredHa ?? job.areaHa) / (job.seconds / 3600)
          : null,
    },
    ground: facts,
    hours,
    weather: summarise(hours),
    weatherSource: weather?.source ?? "",
  }
}
