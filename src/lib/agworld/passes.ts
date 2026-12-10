// src/lib/agworld/passes.ts
// One field, and every time a machine went into it. Turns the raw answer of
// the `field_trail_passes` database function into passes with a kind of work,
// decides which passes are not real work in this field (a ute, a machine on
// the fence, one cutting a corner), and joins the rest into jobs.
// Pure: no network, no database, no map.

import { contains } from "./match"

type LngLat = [number, number]

/** `[lng, lat, time in ms, inside the field's margin (0/1), run]`. */
export type RawPoint = [number, number, number, number, number]

/** One trail as the database function returns it. */
export interface RawTrail {
  id: string
  vehicle_id: string
  operation_id: string
  operation: string | null
  year: number | null
  start: string
  end: string | null
  color: string | null
  width: number | string | null
  operator: string | null
  operator_recorded: boolean
  /** The machine saved on the trail itself. Only recent trails have it. */
  machine: string | null
  /** What that device is set to today. Often not what it was back then. */
  machine_now: string | null
  pts: RawPoint[]
}

export type Work =
  | "Spraying"
  | "Spreading"
  | "Seeding"
  | "Harvest"
  | "Carting"
  | "Swathing"
  | "Mowing"
  | "Baling"
  | "Rolling"
  | "Other work"
  | "Support"

/** A colour and a machine drawing for each kind of work. */
export const WORK: Record<
  Work,
  { colour: string; art: string; order: number }
> = {
  Seeding: { colour: "#d97706", art: "TowBehindSeeder", order: 1 },
  Spraying: { colour: "#0ea5e9", art: "SelfPropelledBoomspray", order: 2 },
  Spreading: { colour: "#a855f7", art: "Spreader", order: 3 },
  Rolling: { colour: "#78716c", art: "Tractor", order: 4 },
  Swathing: { colour: "#84cc16", art: "SelfPropelledSwather", order: 5 },
  Mowing: { colour: "#65a30d", art: "Mower", order: 6 },
  Baling: { colour: "#ca8a04", art: "Baler", order: 7 },
  Harvest: { colour: "#eab308", art: "HeaderDuals", order: 8 },
  Carting: { colour: "#f97316", art: "FourWheelDriveChaserBin", order: 9 },
  "Other work": { colour: "#94a3b8", art: "Tractor", order: 10 },
  Support: { colour: "#64748b", art: "FarmUte", order: 11 },
}

const BY_MACHINE: Array<[RegExp, Work]> = [
  [/boomspray|airplane/i, "Spraying"],
  [/spreader/i, "Spreading"],
  [/seeder/i, "Seeding"],
  [/header|combine/i, "Harvest"],
  [/chaser/i, "Carting"],
  [/swather/i, "Swathing"],
  [/mower/i, "Mowing"],
  [/baler/i, "Baling"],
  [
    /ute|workcar|pointer|truck|roadtrain|loader|telehandler|excavator/i,
    "Support",
  ],
]

const BY_OPERATION: Array<[RegExp, Work]> = [
  [/seed|sow/i, "Seeding"],
  [/harvest/i, "Harvest"],
  [/spray|knock|round ?up|bug|fung|herb/i, "Spraying"],
  [/spread|urea|lime|gypsum|fert/i, "Spreading"],
  [/bal(e|ing)/i, "Baling"],
  [/swath/i, "Swathing"],
  [/hay|mow/i, "Mowing"],
  [/roll/i, "Rolling"],
]

const firstMatch = (
  list: Array<[RegExp, Work]>,
  text: string | null | undefined,
): Work | null =>
  text ? (list.find(([re]) => re.test(text))?.[1] ?? null) : null

export interface WorkGuess {
  work: Work
  /** The machine drawing to use. */
  art: string
  /** False when the trail itself says what machine laid it. */
  guessed: boolean
  /** One short line a person can check. */
  why: string
}

/**
 * What a trail was doing. A trail that recorded its machine says so. Older
 * trails did not, so the kind of work is worked out from the working width
 * and the name of the operation, and marked as a guess.
 */
export function workOf(
  machine: string | null,
  width: number,
  operation: string | null,
): WorkGuess {
  if (machine) {
    const known = firstMatch(BY_MACHINE, machine)
    if (known)
      return {
        work: known,
        art: machine,
        guessed: false,
        why: "Machine recorded on the trail",
      }
    // A tractor does whatever is hitched to it: the operation's name says what.
    const byName = firstMatch(BY_OPERATION, operation)
    return {
      work: byName ?? "Other work",
      art: machine,
      guessed: !!byName,
      why: byName
        ? `Tractor in the "${operation}" operation`
        : "Machine recorded on the trail",
    }
  }
  const byName = firstMatch(BY_OPERATION, operation)
  const from = (work: Work, why: string): WorkGuess => ({
    work,
    art: WORK[work].art,
    guessed: true,
    why,
  })
  // Only a boom or a spreader is this wide.
  if (width >= 24) {
    return byName === "Spreading"
      ? from(
          "Spreading",
          `Guessed: ${width} m wide in the "${operation}" operation`,
        )
      : from("Spraying", `Guessed from the ${width} m working width`)
  }
  if (width <= 5) {
    return byName === "Harvest"
      ? from("Carting", `Guessed: ${width} m wide during "${operation}"`)
      : from("Support", `Guessed from the ${width} m width: a ute or a bin`)
  }
  if (byName)
    return from(byName, `Guessed from the operation's name, "${operation}"`)
  return from("Other work", "No machine recorded on this trail")
}

export interface PassPoint {
  at: LngLat
  /** Epoch ms. */
  t: number
  /** Unbroken stretch inside the field: a new number each time it comes back. */
  leg: number
  /** Inside the true boundary (not just the margin around it). */
  inField: boolean
}

export type RuleId = "support" | "brief" | "fence" | "through"

export const RULES: Array<{ id: RuleId; label: string; meaning: string }> = [
  {
    id: "support",
    label: "Utes, phones, trucks",
    meaning: "Not a working machine",
  },
  {
    id: "brief",
    label: "Under 2 minutes",
    meaning: "In the field for less than two minutes",
  },
  {
    id: "fence",
    label: "On the fence line",
    meaning: "Mostly outside the boundary: it was working next door",
  },
  {
    id: "through",
    label: "Passing through",
    meaning: "Covered under 3% of the field",
  },
]

export interface Pass {
  /** The trail's id. */
  id: string
  vehicleId: string
  operationId: string
  operation: string
  /** First and last moment inside the field, epoch ms. */
  start: number
  end: number
  /** Colour as saved on the trail (a name or a hex value). */
  colour: string | null
  /** Working width, metres. */
  width: number
  operator: string | null
  /** False when the name is the device's account name, not a chosen operator. */
  operatorRecorded: boolean
  work: Work
  art: string
  guessed: boolean
  why: string
  points: PassPoint[]
  legs: number
  /** Metres driven inside the boundary. */
  metresIn: number
  /** Seconds inside the boundary, long stops capped. */
  secondsIn: number
  /** Width × distance, so ground gone over twice counts twice. */
  areaHa: number
  /** Share of the driving that was inside the true boundary, 0..1. */
  insideShare: number
  /** The first rule that says this was not work in this field, if any. */
  rule: RuleId | null
}

const M_PER_DEG = 111_320
const rad = (d: number) => (d * Math.PI) / 180

export function metres(a: LngLat, b: LngLat): number {
  const kx = M_PER_DEG * Math.cos(rad((a[1] + b[1]) / 2))
  return Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * M_PER_DEG)
}

/** A gap this long, or a jump this far, is a new visit to the field. */
const NEW_LEG_MS = 90_000
const NEW_LEG_M = 600
/** A stop longer than this counts as this long. */
const STOP_CAP_S = 300

export function judge(
  pass: Omit<Pass, "rule">,
  fieldHa: number | null,
): RuleId | null {
  if (pass.work === "Support") return "support"
  if (pass.secondsIn < 120) return "brief"
  if (pass.insideShare < 0.35) return "fence"
  if (pass.work === "Carting") return pass.metresIn < 300 ? "through" : null
  const least = Math.max(0.5, (fieldHa ?? 0) * 0.03)
  return pass.areaHa < least ? "through" : null
}

/** One trail's time in one field, or null when it never really went in. */
export function toPass(
  raw: RawTrail,
  boundary: any,
  fieldHa: number | null,
): Pass | null {
  const width = Number(raw.width) || 3
  const points: PassPoint[] = []
  let leg = 0
  let lastRun: number | null = null
  for (const p of raw.pts ?? []) {
    const at: LngLat = [p[0], p[1]]
    const t = p[2]
    const prev = points[points.length - 1]
    if (prev) {
      const gap = t - prev.t
      const far = metres(prev.at, at)
      // The database starts a new run whenever the machine left the margin.
      // A quick swing outside on a headland turn is still the same visit.
      if (
        gap > NEW_LEG_MS ||
        far > NEW_LEG_M ||
        (p[4] !== lastRun && gap > 20_000 && far > 150)
      )
        leg++
    }
    lastRun = p[4]
    points.push({
      at,
      t,
      leg,
      inField: boundary ? contains(boundary, at) : p[3] === 1,
    })
  }
  if (points.length < 2) return null

  let metresIn = 0
  let metresNear = 0
  let secondsIn = 0
  let first: number | null = null
  let last: number | null = null
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    if (a.leg !== b.leg) continue
    const d = metres(a.at, b.at)
    metresNear += d
    if (a.inField && b.inField) {
      metresIn += d
      secondsIn += Math.min((b.t - a.t) / 1000, STOP_CAP_S)
    }
  }
  for (const p of points) {
    if (!p.inField) continue
    first ??= p.t
    last = p.t
  }
  if (first === null || last === null) return null

  const guess = workOf(raw.machine, width, raw.operation)
  const pass: Omit<Pass, "rule"> = {
    id: raw.id,
    vehicleId: raw.vehicle_id,
    operationId: raw.operation_id,
    operation: raw.operation ?? "(no operation)",
    start: first,
    end: last,
    colour: raw.color,
    width,
    operator: raw.operator?.trim() || null,
    operatorRecorded: !!raw.operator_recorded,
    work: guess.work,
    art: guess.art,
    guessed: guess.guessed,
    why: guess.why,
    points,
    legs: leg + 1,
    metresIn,
    secondsIn,
    areaHa: (metresIn * width) / 10_000,
    insideShare: metresNear > 0 ? metresIn / metresNear : 0,
  }
  return { ...pass, rule: judge(pass, fieldHa) }
}

export function toPasses(
  trails: RawTrail[],
  boundary: any,
  fieldHa: number | null,
): Pass[] {
  return trails
    .map((t) => toPass(t, boundary, fieldHa))
    .filter((p): p is Pass => !!p)
    .sort((a, b) => a.start - b.start)
}

// --- Filters ---

export interface PassFilter {
  /** Rules that are switched on: a pass a rule catches is left out. */
  rules: Set<RuleId>
  operationId?: string | null
  work?: Set<Work> | null
  /** A person or device, by `who()`. */
  who?: string | null
}

/** Who to call a pass's driver: the operator, else the device, else "Unknown". */
export const who = (p: Pass) => p.operator ?? "Unknown"

export function filterPasses(passes: Pass[], f: PassFilter): Pass[] {
  return passes.filter(
    (p) =>
      !(p.rule && f.rules.has(p.rule)) &&
      (!f.operationId || p.operationId === f.operationId) &&
      (!f.work || !f.work.size || f.work.has(p.work)) &&
      (!f.who || who(p) === f.who),
  )
}

/** How many passes each rule catches. */
export function ruleCounts(passes: Pass[]): Record<RuleId, number> {
  const out: Record<RuleId, number> = {
    support: 0,
    brief: 0,
    fence: 0,
    through: 0,
  }
  for (const p of passes) if (p.rule) out[p.rule]++
  return out
}

// --- Jobs ---

/** One stretch of a job: a day's work, or a few days run together. */
export interface JobPart {
  start: number
  end: number
  passes: Pass[]
  people: string[]
  areaHa: number
  metres: number
  seconds: number
}

export interface FieldJob {
  id: string
  work: Work
  start: number
  end: number
  passes: Pass[]
  people: string[]
  /** Machine drawings used, most-used first. */
  arts: string[]
  guessed: boolean
  areaHa: number
  metres: number
  seconds: number
  /** The stretches it was done in: more than one for a job done in stages. */
  parts: JobPart[]
  /**
   * Machines that came along without doing the work: chaser bins and trucks
   * carting during a harvest. Drawn and played with the job, never measured:
   * they follow the header about, they do not cover ground.
   */
  support: Pass[]
}

/** Everything to draw for a job: its own trails, then those that came along. */
export const drawnPasses = (job: Pick<FieldJob, "passes" | "support">) =>
  job.support?.length ? [...job.passes, ...job.support] : job.passes

/** Carting this close to a harvest, before or after, is part of it. */
const CARTING_SLACK_MS = 3 * 3_600_000

/**
 * Join passes into jobs: the same kind of work with no more than `gapHours`
 * between one pass ending and the next starting. Seeding over three days by
 * two seeders is one job; spraying a month later is another.
 *
 * `stageOf` (pass id to a key, from `stagesOf`) joins stretches further
 * apart than that when they are one job done in stages: a third of the field
 * sprayed on Monday, a third on Wednesday, the rest on Sunday.
 */
export function toJobs(
  passes: Pass[],
  gapHours = 36,
  stageOf?: Map<string, string>,
): FieldJob[] {
  const jobs = groupJobs(
    passes.filter((p) => p.work !== "Carting"),
    gapHours,
    stageOf,
  )
  // Carting goes with the harvest it was done during, and is a job of its
  // own only when there was none.
  const harvests = jobs.filter((j) => j.work === "Harvest")
  const loose: Pass[] = []
  for (const p of passes.filter((x) => x.work === "Carting")) {
    let home: FieldJob | null = null
    let most = 0
    for (const h of harvests) {
      const shared =
        Math.min(p.end, h.end + CARTING_SLACK_MS) -
        Math.max(p.start, h.start - CARTING_SLACK_MS)
      if (shared >= 0 && (!home || shared > most)) {
        home = h
        most = shared
      }
    }
    if (!home) {
      loose.push(p)
      continue
    }
    home.support.push(p)
    const name = who(p)
    if (!home.people.includes(name)) home.people.push(name)
  }
  for (const h of harvests) h.support.sort((a, b) => a.start - b.start)
  return [...jobs, ...groupJobs(loose, gapHours, stageOf)].sort(
    (a, b) => a.start - b.start,
  )
}

function groupJobs(
  passes: Pass[],
  gapHours: number,
  stageOf?: Map<string, string>,
): FieldJob[] {
  const gap = gapHours * 3_600_000
  type Stretch = JobPart & { work: Work; guessed: boolean }
  const open = new Map<Work, Stretch>()
  const stretches: Stretch[] = []
  for (const p of [...passes].sort((a, b) => a.start - b.start)) {
    let part = open.get(p.work)
    if (!part || p.start - part.end > gap) {
      part = {
        work: p.work,
        start: p.start,
        end: p.end,
        passes: [],
        people: [],
        areaHa: 0,
        metres: 0,
        seconds: 0,
        guessed: false,
      }
      open.set(p.work, part)
      stretches.push(part)
    }
    part.passes.push(p)
    part.end = Math.max(part.end, p.end)
    part.areaHa += p.areaHa
    part.metres += p.metresIn
    part.seconds += p.secondsIn
    part.guessed ||= p.guessed
    const name = who(p)
    if (!part.people.includes(name)) part.people.push(name)
  }

  const groups = new Map<string, Stretch[]>()
  for (const part of stretches) {
    const own = `${part.work}-${part.start}`
    const key = `${part.work}|${stageOf?.get(part.passes[0].id) ?? own}`
    groups.set(key, [...(groups.get(key) ?? []), part])
  }

  const jobs: FieldJob[] = []
  for (const list of groups.values()) {
    const first = list[0]
    const all = list.flatMap((x) => x.passes)
    const count = new Map<string, number>()
    for (const p of all) count.set(p.art, (count.get(p.art) ?? 0) + p.metresIn)
    jobs.push({
      id: `${first.work}-${first.start}`,
      work: first.work,
      start: first.start,
      end: Math.max(...list.map((x) => x.end)),
      passes: all,
      people: [...new Set(list.flatMap((x) => x.people))],
      arts: [...count].sort((a, b) => b[1] - a[1]).map(([art]) => art),
      guessed: list.some((x) => x.guessed),
      areaHa: list.reduce((n, x) => n + x.areaHa, 0),
      metres: list.reduce((n, x) => n + x.metres, 0),
      seconds: list.reduce((n, x) => n + x.seconds, 0),
      parts: list.map(({ work: _w, guessed: _g, ...part }) => part),
      support: [],
    })
  }
  return jobs.sort((a, b) => a.start - b.start)
}

/**
 * A short tag for a machine's name chip. A device name with a number in it
 * ("Tablet 4") becomes "T4"; a person is their first name.
 */
export function tagFor(name: string | null): string {
  const clean = (name ?? "").trim()
  if (!clean) return ""
  const numbered = clean.match(/^(.*?)[\s-]*(\d+)\s*$/)
  if (numbered && numbered[1].trim()) {
    const initials = numbered[1]
      .trim()
      .split(/\s+/)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("")
    return `${initials}${numbered[2]}`
  }
  return clean.split(/\s+/)[0]
}
