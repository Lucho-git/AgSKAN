// src/lib/agworld/trailJobs.ts
// A trail and the Agworld job it is doing.
//
// When a trail starts: which paddock the machine is at, and which of that
// paddock's open jobs suits the machine, the earliest due first. The one
// the driver agrees to is the trail's input for the whole session: the
// kind of work and the mix. When it ends: the ground the trail covered in
// each paddock, set against that paddock's plan for the same job, as the
// actual it would make.
//
// All of it is plain working-out. Nothing here reads or writes Agworld.

import { CLOSE_AT, byDue, isQuantity, num, qty, scalar } from "./format"
import type { JobFull, JobRow } from "./jobs"
import { agWorkOf, type AgWork } from "./parallels"
import { workOf, type Work } from "./passes"

export type LngLat = [number, number]

/** A paddock as the map draws it. */
export interface Ground {
  id: string
  name: string
  /** Hectares, as the farm recorded them. */
  ha: number
  /** Polygon rings, outer first; a paddock in several parts has several. */
  polygons: LngLat[][][]
  bbox: [number, number, number, number]
}

// --- Where the machine is ---

const inRing = (at: LngLat, ring: LngLat[]) => {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (
      yi > at[1] !== yj > at[1] &&
      at[0] < ((xj - xi) * (at[1] - yi)) / (yj - yi) + xi
    )
      inside = !inside
  }
  return inside
}

/** Whether a point is on a paddock's ground (holes are not). */
export function onGround(at: LngLat, ground: Ground): boolean {
  const [w, s, e, n] = ground.bbox
  if (at[0] < w || at[0] > e || at[1] < s || at[1] > n) return false
  return ground.polygons.some(
    (rings) =>
      !!rings[0] &&
      inRing(at, rings[0]) &&
      !rings.slice(1).some((hole) => inRing(at, hole)),
  )
}

// Metres east and north of `from`, near enough over a farm.
const flat = (from: LngLat, to: LngLat): [number, number] => [
  (to[0] - from[0]) * 111_320 * Math.cos((from[1] * Math.PI) / 180),
  (to[1] - from[1]) * 110_540,
]

function metresToRing(at: LngLat, ring: LngLat[]): number {
  let best = Infinity
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = flat(at, ring[i])
    const [bx, by] = flat(at, ring[(i + 1) % ring.length])
    const dx = bx - ax
    const dy = by - ay
    const along = dx || dy ? -(ax * dx + ay * dy) / (dx * dx + dy * dy) : 0
    const t = Math.max(0, Math.min(1, along))
    best = Math.min(best, Math.hypot(ax + dx * t, ay + dy * t))
  }
  return best
}

/** Metres from a point to a paddock: nothing when it is on it. */
export function metresTo(at: LngLat, ground: Ground): number {
  if (onGround(at, ground)) return 0
  let best = Infinity
  for (const rings of ground.polygons)
    for (const ring of rings) best = Math.min(best, metresToRing(at, ring))
  return best
}

/** How far off a paddock can be and still be "the one I'm at". */
export const NEAR_METRES = 1500

/** The paddock the machine is on, or the closest one within reach. */
export function nearestGround(
  at: LngLat,
  grounds: Ground[],
  within: number = NEAR_METRES,
): { ground: Ground; metres: number } | null {
  let best: { ground: Ground; metres: number } | null = null
  for (const ground of grounds) {
    const metres = metresTo(at, ground)
    if (metres <= within && (!best || metres < best.metres))
      best = { ground, metres }
  }
  return best
}

// --- Which job suits the machine ---

/** What a machine does, from what it is and the operation it is in. */
export function machineWork(
  machine: string | null,
  swath: number,
  operation: string | null,
): Work {
  return workOf(machine, swath, operation).work
}

/**
 * Whether an Agworld job is work this machine does. A job that only says
 * products go on suits a sprayer or a spreader; a tractor could be on
 * anything; a ute or a bin is on nothing.
 */
export function suits(work: Work, job: AgWork): boolean {
  if (!job || work === "Support" || work === "Carting") return false
  if (job === work) return true
  if (job === "Inputs") return work === "Spraying" || work === "Spreading"
  return work === "Other work"
}

/**
 * A paddock's jobs this machine could be doing, the earliest due first.
 * A plan that has been turned into a work order stands back for it.
 */
export function jobsFor(rows: JobRow[], work: Work): JobRow[] {
  const ordered = new Set(
    rows.filter((row) => row.kind === "work_order").map((row) => row.parentId),
  )
  return rows
    .filter(
      (row) =>
        (row.kind === "plan" || row.kind === "work_order") &&
        !ordered.has(row.id) &&
        suits(work, agWorkOf(row)),
    )
    .sort(byDue)
}

// --- The input: what the trail is putting on ---

export interface MixLine {
  name: string
  kind: "product" | "seeding"
  /** "1.2 L/ha" */
  rate: string
}

/** What a job puts on, in the order Agworld lists it. */
export function mixOf(job: JobFull): MixLine[] {
  return job.lines
    .filter((line) => line.kind !== "operation")
    .slice()
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((line) => ({
      name: line.name,
      kind: line.kind as MixLine["kind"],
      rate: line.rate === null ? "" : qty(line.rate),
    }))
}

/** What the driver agreed to when the trail started. */
export interface TrailInput {
  jobId: string
  jobName: string
  work: Work
  mix: MixLine[]
  /** The paddock the trail started at. */
  groundId: string
  paddock: string
  /** The trail it belongs to, once that has an id. */
  trailId: string | null
  at: number
}

const plain = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ")

/**
 * The job on another paddock that the same input fills: the one with the
 * same name, the earliest due. A trail carries one mix for the session, so
 * a different job on the next paddock is not this trail's work.
 */
export function sameJobOn(rows: JobRow[], input: TrailInput): JobRow | null {
  return (
    jobsFor(rows, input.work).find(
      (row) => plain(row.name) === plain(input.jobName),
    ) ?? null
  )
}

// --- The ground a trail has covered ---

/** Further apart than this and the two points are not one pass. */
const GAP_METRES = 250
const GAP_MS = 120_000
/** Less than this in a paddock is a turn on the headland, not work. */
export const LEAST_HA = 0.2

/**
 * Hectares laid in each paddock: width by distance, as the map counts a
 * running trail, and never more than the paddock holds.
 */
export function coveredGround(
  points: Array<{ at: LngLat; t: number }>,
  swath: number,
  grounds: Ground[],
): Map<string, number> {
  const out = new Map<string, number>()
  let last: Ground | null = null
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const [dx, dy] = flat(a.at, b.at)
    const metres = Math.hypot(dx, dy)
    if (!metres || metres > GAP_METRES || b.t - a.t > GAP_MS) continue
    const mid: LngLat = [(a.at[0] + b.at[0]) / 2, (a.at[1] + b.at[1]) / 2]
    const ground: Ground | null =
      last && onGround(mid, last)
        ? last
        : (grounds.find((g) => onGround(mid, g)) ?? null)
    last = ground
    if (!ground) continue
    out.set(ground.id, (out.get(ground.id) ?? 0) + (metres * swath) / 10_000)
  }
  for (const ground of grounds) {
    const ha = out.get(ground.id)
    if (ha === undefined) continue
    if (ha < LEAST_HA) out.delete(ground.id)
    else if (ground.ha > 0) out.set(ground.id, Math.min(ha, ground.ha))
  }
  return out
}

// --- Plan to actual ---

export interface ActualLine {
  name: string
  /** What the plan has going on this paddock: "144 L". */
  planned: string
  /** What the covered ground took: "74.4 L". */
  actual: string
}

export interface ActualRow {
  groundId: string
  paddock: string
  doneHa: number
  /** Hectares the plan has on this paddock. */
  plannedHa: number | null
  /** Covered, as a share of the plan (never over the whole). */
  share: number | null
  /** The job this fills; null when the paddock has no plan for it. */
  jobId: string | null
  jobName: string | null
  lines: ActualLine[]
  /** Whether this would finish the plan, as Agworld counts it. */
  complete: boolean
}

/**
 * What a trail's ground in one paddock makes of that paddock's plan: the
 * hectares done against the hectares planned, and each product scaled to
 * the ground covered.
 */
export function toActual(
  ground: { id: string; name: string; ha: number },
  doneHa: number,
  job: JobFull | null,
  boundaryId: string | null = null,
): ActualRow {
  const field = job
    ? (job.fields.find((f) => boundaryId && f.boundaryId === boundaryId) ??
      job.fields.find((f) => plain(f.name) === plain(ground.name)) ??
      (job.fields.length === 1 ? job.fields[0] : null))
    : null
  // (A job on several paddocks that names none of them as this one: the
  // paddock's own hectares, never the whole job's.)
  const plannedHa = job
    ? (field?.area ??
      (job.fields.length > 1 ? null : scalar(job.area)) ??
      ground.ha)
    : null
  const share = plannedHa ? Math.min(1, doneHa / plannedHa) : null
  // A line's total is for the whole job: this paddock's part of it first.
  const jobHa = job ? (scalar(job.area) ?? plannedHa) : null
  const part = plannedHa && jobHa ? Math.min(1, plannedHa / jobHa) : 1
  const lines: ActualLine[] = job
    ? job.lines
        .filter((line) => line.kind !== "operation")
        .slice()
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        .map((line) => {
          const total = scalar(line.total)
          const units = isQuantity(line.total) ? ` ${line.total.units}` : ""
          return {
            name: line.name,
            planned: total === null ? "" : `${num(total * part, 1)}${units}`,
            actual:
              total === null || share === null
                ? ""
                : `${num(total * part * share, 1)}${units}`,
          }
        })
    : []
  return {
    groundId: ground.id,
    paddock: ground.name,
    doneHa,
    plannedHa,
    share,
    jobId: job?.row.id ?? null,
    jobName: job?.row.name ?? null,
    lines,
    complete: share !== null && share >= CLOSE_AT,
  }
}

// --- What has been put against a job ---

/** A trail's work put against a job. */
export interface TrailActual {
  trailId: string | null
  at: number
  jobId: string
  jobName: string
  groundId: string
  paddock: string
  doneHa: number
  plannedHa: number | null
  /** The driver said the job is finished; otherwise it stays open. */
  complete: boolean
  by: string
}

/** Everything put against one job so far. */
export function doneFor(
  actuals: TrailActual[],
  jobId: string,
): { ha: number; complete: boolean; trails: number } {
  const mine = actuals.filter((a) => a.jobId === jobId)
  return {
    ha: mine.reduce((sum, a) => sum + a.doneHa, 0),
    complete: mine.some((a) => a.complete),
    trails: mine.length,
  }
}

/** "62 of 120 ha" */
export function haOf(done: number, planned: number | null): string {
  return planned
    ? `${num(done, 1)} of ${num(planned, 1)} ha`
    : `${num(done, 1)} ha`
}
