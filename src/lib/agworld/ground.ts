// src/lib/agworld/ground.ts
// The ground a job went over, worked out on a grid laid across the field:
// how much was covered, how much was gone over twice, and how much of the
// field no machine has ever been on. Pure.
import { ringsOf } from "./coverage"
import { polygonsOf } from "./match"
import type { FieldJob, Pass, Work } from "./passes"

const M_PER_DEG = 111_320

export interface Grid {
  /** Side of one square, metres. */
  cell: number
  cols: number
  rows: number
  west: number
  north: number
  /** Metres to a degree, east-west and north-south. */
  kx: number
  ky: number
  /** 1 where the square's middle is inside the boundary. */
  inside: Uint8Array
  /** Squares inside the boundary. */
  cellsIn: number
}

/** A grid over a boundary, with a margin, kept to about `most` squares. */
export function makeGrid(
  boundary: any,
  most = 320_000,
  marginM = 40,
): Grid | null {
  const rings = ringsOf(boundary)
  if (!rings.length) return null
  let west = Infinity
  let south = Infinity
  let east = -Infinity
  let north = -Infinity
  for (const ring of rings)
    for (const p of ring) {
      if (p[0] < west) west = p[0]
      if (p[0] > east) east = p[0]
      if (p[1] < south) south = p[1]
      if (p[1] > north) north = p[1]
    }
  if (!Number.isFinite(west)) return null
  const ky = M_PER_DEG
  const kx = M_PER_DEG * Math.cos((((south + north) / 2) * Math.PI) / 180)
  west -= marginM / kx
  east += marginM / kx
  south -= marginM / ky
  north += marginM / ky
  const wide = (east - west) * kx
  const tall = (north - south) * ky
  const cell = Math.max(2, Math.sqrt((wide * tall) / most))
  const cols = Math.max(1, Math.ceil(wide / cell))
  const rows = Math.max(1, Math.ceil(tall / cell))
  const inside = new Uint8Array(cols * rows)

  // Fill each polygon row by row; holes flip the fill back off.
  const polys = polygonsOf(boundary)
  for (const poly of polys.length ? polys : [rings]) {
    const edges: Array<[number, number, number, number]> = []
    for (const ring of poly)
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]
        const b = ring[(i + 1) % ring.length]
        edges.push([
          (a[0] - west) * kx,
          (north - a[1]) * ky,
          (b[0] - west) * kx,
          (north - b[1]) * ky,
        ])
      }
    for (let r = 0; r < rows; r++) {
      const y = (r + 0.5) * cell
      const xs: number[] = []
      for (const [x1, y1, x2, y2] of edges)
        if (y1 <= y !== y2 <= y)
          xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1))
      xs.sort((a, b) => a - b)
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const from = Math.max(0, Math.ceil(xs[i] / cell - 0.5))
        const to = Math.min(cols - 1, Math.floor(xs[i + 1] / cell - 0.5))
        for (let c = from; c <= to; c++) inside[r * cols + c] = 1
      }
    }
  }
  let cellsIn = 0
  for (let i = 0; i < inside.length; i++) cellsIn += inside[i]
  return { cell, cols, rows, west, north, kx, ky, inside, cellsIn }
}

/** Going over the same square again this soon is the same sweep, not overlap. */
const SAME_SWEEP_MS = 20_000
/** Slower than this, metres a second, and the machine is standing. */
const MOVING = 0.28

/**
 * Lay passes onto a grid. Each square counts how many separate times a
 * machine's full width went over it.
 */
export function stamp(grid: Grid, passes: Pass[]): Uint8Array {
  const { cell, cols, rows, west, north, kx, ky } = grid
  const count = new Uint8Array(cols * rows)
  const lastT = new Float64Array(cols * rows)
  const lastPass = new Int32Array(cols * rows).fill(-1)
  passes.forEach((pass, n) => {
    const half = pass.width / 2
    const pts = pass.points
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]
      const b = pts[i]
      if (a.leg !== b.leg) continue
      const ax = (a.at[0] - west) * kx
      const ay = (north - a.at[1]) * ky
      const bx = (b.at[0] - west) * kx
      const by = (north - b.at[1]) * ky
      const len = Math.hypot(bx - ax, by - ay)
      const secs = (b.t - a.t) / 1000
      if (len < 0.5 || (secs > 0 && len / secs < MOVING)) continue
      const ux = (bx - ax) / len
      const uy = (by - ay) / len
      // The strip this stretch covered: `len` long, the machine's width wide.
      const ex = Math.abs(ux) * len + Math.abs(uy) * pass.width
      const ey = Math.abs(uy) * len + Math.abs(ux) * pass.width
      const mx = (ax + bx) / 2
      const my = (ay + by) / 2
      const c0 = Math.max(0, Math.floor((mx - ex / 2) / cell))
      const c1 = Math.min(cols - 1, Math.floor((mx + ex / 2) / cell))
      const r0 = Math.max(0, Math.floor((my - ey / 2) / cell))
      const r1 = Math.min(rows - 1, Math.floor((my + ey / 2) / cell))
      for (let r = r0; r <= r1; r++) {
        const dy = (r + 0.5) * cell - ay
        for (let c = c0; c <= c1; c++) {
          const dx = (c + 0.5) * cell - ax
          const along = dx * ux + dy * uy
          if (along < 0 || along > len) continue
          if (Math.abs(dy * ux - dx * uy) > half) continue
          const k = r * cols + c
          const again = lastPass[k] === n && b.t - lastT[k] < SAME_SWEEP_MS
          if (!again && count[k] < 255) count[k]++
          lastPass[k] = n
          lastT[k] = b.t
        }
      }
    }
  })
  return count
}

export interface JobGround {
  /** Times each square was gone over. */
  count: Uint8Array
  /** Inside the boundary and gone over at least once, hectares. */
  coveredHa: number
  /** Inside the boundary and gone over more than once. */
  overlapHa: number
  /** Every time over every square, added up: what a rate was applied to. */
  appliedHa: number
  /** Inside the boundary and not touched by this job. */
  missedHa: number
  /** Worked outside the boundary. */
  outsideHa: number
}

function measure(grid: Grid, count: Uint8Array): JobGround {
  const ha = (grid.cell * grid.cell) / 10_000
  let covered = 0
  let overlap = 0
  let applied = 0
  let outside = 0
  for (let k = 0; k < count.length; k++) {
    const n = count[k]
    if (!n) continue
    if (!grid.inside[k]) {
      outside++
      continue
    }
    covered++
    applied += n
    if (n > 1) overlap++
  }
  return {
    count,
    coveredHa: covered * ha,
    overlapHa: overlap * ha,
    appliedHa: applied * ha,
    missedHa: (grid.cellsIn - covered) * ha,
    outsideHa: outside * ha,
  }
}

/** Work that is meant to go over the whole field. */
const FULL_COVER: Work[] = ["Seeding", "Spraying", "Spreading", "Harvest"]

/** Work that goes over a field once, so later days on new ground are the same job. */
const STAGED: Work[] = [
  "Seeding",
  "Spraying",
  "Spreading",
  "Harvest",
  "Mowing",
  "Swathing",
  "Baling",
  "Rolling",
]
const DAY = 86_400_000
/** A later stretch can carry a job on if it starts within this many days. */
export const STAGE_DAYS = 10
/** ...and at least this share of what it covers is ground the job had not done. */
export const STAGE_FRESH = 0.6
/** ...and it goes back over less than this share of what the job had done. */
export const STAGE_REDO = 0.5
/** A small stretch this soon after is the job being finished off, wherever it goes. */
export const FINISH_DAYS = 3
export const FINISH_SHARE = 0.15

/**
 * Which stretches of work are one job done in stages. A paddock is often
 * sprayed a piece at a time over a week; each piece goes onto ground the
 * others left, where a second coat would go back over the same ground.
 *
 * Takes the jobs as `toJobs` first makes them and returns each pass's stage
 * key, to hand back to `toJobs`.
 */
export function stagesOf(boundary: any, jobs: FieldJob[]): Map<string, string> {
  const out = new Map<string, string>()
  const byWork = new Map<Work, FieldJob[]>()
  for (const j of [...jobs].sort((a, b) => a.start - b.start))
    if (STAGED.includes(j.work))
      byWork.set(j.work, [...(byWork.get(j.work) ?? []), j])
  let grid: Grid | null | undefined
  for (const list of byWork.values()) {
    const near = list.some(
      (j, i) => i > 0 && j.start - list[i - 1].end <= STAGE_DAYS * DAY,
    )
    if (!near) continue
    // Coarse is enough to tell new ground from old, and quick.
    if (grid === undefined) grid = makeGrid(boundary, 60_000)
    if (!grid) return out
    const { inside } = grid
    const open: Array<{
      key: string
      end: number
      done: Uint8Array
      cells: number
    }> = []
    for (const job of list) {
      const count = stamp(grid, job.passes)
      let cells = 0
      for (let k = 0; k < count.length; k++) if (count[k] && inside[k]) cells++
      let home: (typeof open)[number] | null = null
      for (let i = open.length - 1; i >= 0 && !home && cells; i--) {
        const c = open[i]
        const days = (job.start - c.end) / DAY
        if (days > STAGE_DAYS) continue
        let fresh = 0
        for (let k = 0; k < count.length; k++)
          if (count[k] && inside[k] && !c.done[k]) fresh++
        const finishing =
          days <= FINISH_DAYS && cells <= FINISH_SHARE * grid.cellsIn
        // Going back over most of what is done is another coat, however
        // much new ground comes with it: a knockdown on one corner, then a
        // pre-emergent over the whole paddock.
        const redone = c.cells > 0 && (cells - fresh) / c.cells >= STAGE_REDO
        if ((fresh / cells >= STAGE_FRESH && !redone) || finishing) home = c
      }
      if (!home) {
        home = {
          key: job.id,
          end: job.end,
          done: new Uint8Array(count.length),
          cells: 0,
        }
        open.push(home)
      }
      for (let k = 0; k < count.length; k++)
        if (count[k] && inside[k] && !home.done[k]) {
          home.done[k] = 1
          home.cells++
        }
      home.end = Math.max(home.end, job.end)
      for (const p of job.passes) out.set(p.id, home.key)
    }
  }
  return out
}

export interface Survey {
  grid: Grid
  /** The boundary's area on the grid, hectares. */
  fieldHa: number
  byJob: Map<string, JobGround>
  /** For a job done in stages, each stage's ground, in order. */
  byPart: Map<string, JobGround[]>
  /** 1 where any full-cover job has ever been. */
  ever: Uint8Array
  /** Inside the boundary and worked by some job in the period. */
  workedHa: number
  /** Inside the boundary and never worked: trees, rock, water, or just missed. */
  neverHa: number
  /** How many jobs the "ever worked" ground rests on. */
  basis: number
}

/** Every job's ground in one field, and the ground no job has touched. */
export function survey(boundary: any, jobs: FieldJob[]): Survey | null {
  const grid = makeGrid(boundary)
  if (!grid) return null
  const ha = (grid.cell * grid.cell) / 10_000
  const byJob = new Map<string, JobGround>()
  const byPart = new Map<string, JobGround[]>()
  const ever = new Uint8Array(grid.cols * grid.rows)
  let basis = 0
  for (const job of jobs) {
    let ground: JobGround
    if (job.parts.length > 1) {
      // Each stage on its own, then all of them laid on top of each other.
      const parts = job.parts.map((p) => measure(grid, stamp(grid, p.passes)))
      const count = new Uint8Array(grid.cols * grid.rows)
      for (const p of parts)
        for (let k = 0; k < count.length; k++)
          if (p.count[k]) count[k] = Math.min(255, count[k] + p.count[k])
      ground = measure(grid, count)
      byPart.set(job.id, parts)
    } else ground = measure(grid, stamp(grid, job.passes))
    byJob.set(job.id, ground)
    if (!FULL_COVER.includes(job.work)) continue
    basis++
    for (let k = 0; k < ever.length; k++)
      if (ground.count[k] && grid.inside[k]) ever[k] = 1
  }
  let worked = 0
  for (let k = 0; k < ever.length; k++) worked += ever[k]
  return {
    grid,
    fieldHa: grid.cellsIn * ha,
    byJob,
    byPart,
    ever,
    workedHa: worked * ha,
    neverHa: (grid.cellsIn - worked) * ha,
    basis,
  }
}

/**
 * A job's ground as colours, one pixel a square: [r, g, b, a] rows, top
 * first. Once over is the job's colour, twice or more is `twice`, ground in
 * the field this job missed is `missed`, and ground no job has worked is
 * `never`.
 */
export function paint(
  s: Survey,
  ground: JobGround,
  colours: {
    once: [number, number, number]
    twice: [number, number, number]
    missed: [number, number, number]
    never: [number, number, number]
  },
): Uint8ClampedArray {
  const { grid } = s
  const out = new Uint8ClampedArray(grid.cols * grid.rows * 4)
  const useNever = s.basis >= 2
  for (let k = 0; k < ground.count.length; k++) {
    const n = ground.count[k]
    let c: [number, number, number] | null = null
    let a = 255
    if (grid.inside[k]) {
      if (n > 1) c = colours.twice
      else if (n === 1) c = colours.once
      else if (useNever && !s.ever[k]) {
        // Striped, so it reads as "not farmed" and not as "missed".
        const stripe = ((k % grid.cols) + Math.floor(k / grid.cols)) % 6 < 2
        c = stripe ? colours.missed : colours.never
      } else c = colours.missed
    } else if (n) {
      c = colours.once
      a = 90
    }
    if (!c) continue
    out[k * 4] = c[0]
    out[k * 4 + 1] = c[1]
    out[k * 4 + 2] = c[2]
    out[k * 4 + 3] = a
  }
  return out
}

export interface StageGround {
  /** Inside the boundary and gone over in this stage. */
  coveredHa: number
  /** Of that, ground no earlier stage of the job had done. */
  freshHa: number
  /** Of that, ground an earlier stage had already done. */
  againHa: number
}

/** What each stage of a job added: empty for a job done in one go. */
export function stageGround(s: Survey, jobId: string): StageGround[] {
  const parts = s.byPart.get(jobId)
  if (!parts) return []
  const { grid } = s
  const ha = (grid.cell * grid.cell) / 10_000
  const done = new Uint8Array(grid.cols * grid.rows)
  return parts.map((p) => {
    let fresh = 0
    let again = 0
    for (let k = 0; k < done.length; k++) {
      if (!p.count[k] || !grid.inside[k]) continue
      if (done[k]) again++
      else fresh++
      done[k] = 1
    }
    return {
      coveredHa: (fresh + again) * ha,
      freshHa: fresh * ha,
      againHa: again * ha,
    }
  })
}

/**
 * One stage of a job as colours, like `paint`: this stage's ground is
 * `now`, ground the earlier stages did is `before`, the rest of the field
 * is `missed` (or striped where no job has ever been).
 */
export function paintStage(
  s: Survey,
  jobId: string,
  index: number,
  colours: {
    now: [number, number, number]
    before: [number, number, number]
    missed: [number, number, number]
    never: [number, number, number]
  },
): Uint8ClampedArray | null {
  const parts = s.byPart.get(jobId)
  const mine = parts?.[index]
  if (!parts || !mine) return null
  const { grid } = s
  const out = new Uint8ClampedArray(grid.cols * grid.rows * 4)
  const useNever = s.basis >= 2
  for (let k = 0; k < mine.count.length; k++) {
    let c: [number, number, number] | null = null
    let a = 255
    if (grid.inside[k]) {
      if (mine.count[k]) c = colours.now
      else if (parts.some((p, i) => i < index && p.count[k])) c = colours.before
      else if (useNever && !s.ever[k]) {
        const stripe = ((k % grid.cols) + Math.floor(k / grid.cols)) % 6 < 2
        c = stripe ? colours.missed : colours.never
      } else c = colours.missed
    } else if (mine.count[k]) {
      c = colours.now
      a = 90
    }
    if (!c) continue
    out[k * 4] = c[0]
    out[k * 4 + 1] = c[1]
    out[k * 4 + 2] = c[2]
    out[k * 4 + 3] = a
  }
  return out
}
