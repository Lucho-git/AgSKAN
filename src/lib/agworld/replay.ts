// src/lib/agworld/replay.ts
// The clock for replaying a field. Same idea as the new map viewer's set
// replay: every machine runs on one shared clock, and any stretch where
// nobody moved is cut down to a few seconds, so a year of work in one field
// plays as one unbroken run.
// Pure: no map and no timers. The map component drives it.

import { metres, type Pass, type PassPoint } from "./passes"

type LngLat = [number, number]

export interface ClockPoint extends PassPoint {
  /** Where this point sits on the shared clock, ms from its start. */
  axis: number
}

/** One unbroken visit to the field by one machine. */
export interface Leg {
  pass: Pass
  /** The job this pass belongs to, when the caller says. */
  jobId: string | null
  points: ClockPoint[]
  from: number
  to: number
}

export interface Clock {
  legs: Leg[]
  /** Real time against the clock, at every place idle time was cut out. */
  breaks: Array<{ real: number; axis: number; length: number }>
  /** Length of the clock, ms. */
  total: number
  /** Seconds the whole thing takes at 1×. */
  seconds: number
}

/** Nobody moving for longer than this is cut down to this. */
export const IDLE_CUT_MS = 6000
/** Slower than this (metres a second, about 1 km/h) is standing still. */
const MOVING_MS = 0.28

/**
 * At 1× a machine goes over about this many metres of ground a second: fast
 * enough to watch a paddock fill in, slow enough to follow one machine.
 */
const GROUND_PER_SECOND = 220

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v))

function search<T>(list: T[], value: number, key: (item: T) => number): number {
  let lo = 0
  let hi = list.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (key(list[mid]) <= value) lo = mid
    else hi = mid - 1
  }
  return lo
}

export function buildClock(
  passes: Pass[],
  jobOf: (p: Pass) => string | null = () => null,
): Clock | null {
  const legs: Leg[] = []
  for (const pass of passes) {
    let current: ClockPoint[] = []
    let leg = -1
    const close = () => {
      if (current.length > 1)
        legs.push({ pass, jobId: jobOf(pass), points: current, from: 0, to: 0 })
    }
    for (const p of pass.points) {
      if (p.leg !== leg) {
        close()
        current = []
        leg = p.leg
      }
      current.push({ ...p, axis: 0 })
    }
    close()
  }
  if (!legs.length) return null

  // When was anybody moving? A stretch between two recorded points counts in
  // full if the machine covered ground, and for a few seconds if it sat still.
  const spans: Array<[number, number]> = []
  for (const l of legs) {
    for (let i = 1; i < l.points.length; i++) {
      const p = l.points[i - 1]
      const q = l.points[i]
      const dt = q.t - p.t
      if (dt <= 0) continue
      const moving = metres(p.at, q.at) / (dt / 1000) >= MOVING_MS
      spans.push([p.t, moving ? q.t : p.t + Math.min(dt, IDLE_CUT_MS)])
    }
  }
  if (!spans.length) return null
  spans.sort((x, y) => x[0] - y[0])
  const breaks: Clock["breaks"] = []
  let start = spans[0][0]
  let end = spans[0][1]
  let axis = 0
  for (let i = 1; i <= spans.length; i++) {
    const next = spans[i]
    if (next && next[0] <= end + IDLE_CUT_MS) {
      end = Math.max(end, next[1])
      continue
    }
    breaks.push({ real: start, axis, length: end - start })
    axis += end - start + IDLE_CUT_MS
    if (next) [start, end] = next
  }
  axis -= IDLE_CUT_MS
  const onClock = (t: number) => {
    const b = breaks[search(breaks, t, (x) => x.real)]
    return b.axis + clamp(t - b.real, 0, b.length + IDLE_CUT_MS)
  }

  let driven = 0
  let worked = 0
  for (const l of legs) {
    l.points.forEach((p, i) => {
      p.axis = onClock(p.t)
      if (i) driven += metres(l.points[i - 1].at, p.at)
    })
    l.from = l.points[0].axis
    l.to = l.points[l.points.length - 1].axis
    worked += l.to - l.from
  }
  legs.sort((a, b) => a.from - b.from)

  const total = Math.max(1, axis)
  const pace = worked > 0 ? driven / (worked / 1000) : 0
  // Between 20 and 240 times real time, whatever the GPS says.
  const squeeze = clamp(pace > 0 ? GROUND_PER_SECOND / pace : 120, 20, 240)
  return { legs, breaks, total, seconds: Math.max(10, total / 1000 / squeeze) }
}

/** The real time the clock has reached. */
export function realTime(clock: Clock, cursor: number): number {
  const b = clock.breaks[search(clock.breaks, cursor, (x) => x.axis)]
  return b.real + clamp(cursor - b.axis, 0, b.length)
}

/** Where a real moment sits on the clock. */
export function clockTime(clock: Clock, real: number): number {
  if (real <= clock.breaks[0].real) return 0
  const b = clock.breaks[search(clock.breaks, real, (x) => x.real)]
  return Math.min(
    clock.total,
    b.axis + clamp(real - b.real, 0, b.length + IDLE_CUT_MS),
  )
}

export interface Spot {
  at: LngLat
  /** Index of the last point already passed. */
  index: number
  /** Compass heading, degrees; null when it has not moved far enough to tell. */
  heading: number | null
  /** Ground speed, km/h. */
  speed: number
}

function bearing(a: LngLat, b: LngLat): number {
  const kx = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180)
  const deg = (Math.atan2((b[0] - a[0]) * kx, b[1] - a[1]) * 180) / Math.PI
  return (deg + 360) % 360
}

/** Where a machine is on its leg when the clock reads `cursor`. */
export function locate(leg: Leg, cursor: number): Spot {
  const pts = leg.points
  const last = pts.length - 1
  const index = Math.min(
    search(pts, cursor, (p) => p.axis),
    last,
  )
  const a = pts[index]
  const b = pts[Math.min(index + 1, last)]
  let at = a.at
  if (b.axis > a.axis) {
    const f = clamp((cursor - a.axis) / (b.axis - a.axis), 0, 1)
    at = [a.at[0] + (b.at[0] - a.at[0]) * f, a.at[1] + (b.at[1] - a.at[1]) * f]
  }
  // It points the way the path runs over the next few points.
  const ahead = pts[Math.min(last, index + 2)]
  const heading = metres(a.at, ahead.at) > 2 ? bearing(a.at, ahead.at) : null
  // Speed is the ground between the recorded points either side, over the
  // real time between them, so a stop reads as a stop.
  const real = b.t - a.t
  const ground = metres(a.at, b.at)
  const speed = real > 0 ? clamp((ground / (real / 1000)) * 3.6, 0, 80) : 0
  return { at, index, heading, speed: ground < 1 ? 0 : speed }
}

/** The legs under way when the clock reads `cursor`. */
export function activeLegs(clock: Clock, cursor: number): Leg[] {
  return clock.legs.filter((l) => cursor >= l.from && cursor < l.to)
}
