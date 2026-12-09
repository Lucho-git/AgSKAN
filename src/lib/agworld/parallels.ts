// src/lib/agworld/parallels.ts
// Lining up what AgSKAN saw happen in a field with what Agworld has written
// down for it: the plan, the work order, the actual. Agworld's jobs are first
// tied into threads (a plan and everything recorded against it), then each
// thread is matched to the AgSKAN job of the same kind nearest in time.
// Pure: no network.

import type { JobKind } from "./format"
import type { JobRow } from "./jobs"
import type { FieldJob, Work } from "./passes"

const DAY = 86_400_000

/** "Inputs": products went on, but the name does not say sprayed or spread. */
export type AgWork = Work | "Inputs" | null

const BY_NAME: Array<[RegExp, Work]> = [
  [/seed|sow|plant/i, "Seeding"],
  [/harvest|reap/i, "Harvest"],
  [/swath|windrow/i, "Swathing"],
  [/bal(e|ing)/i, "Baling"],
  [/mow|hay|silage/i, "Mowing"],
  [/roll/i, "Rolling"],
  [
    /spread|urea|lime|gypsum|top ?dress|fert|potash|\bsuper\b|\bnpk\b|\bmop\b|\bsoa\b/i,
    "Spreading",
  ],
  [
    /spray|knock|pre[- ]?em|post[- ]?em|fung|insect|herb|desicc|weed|glyph|round ?up|bug|grub|aphid|mite|\bipm\b/i,
    "Spraying",
  ],
]

/** What kind of work an Agworld job is, from its name and what it carries. */
export function agWorkOf(row: {
  name: string
  seedingIds: string[]
  productIds: string[]
}): AgWork {
  const named = BY_NAME.find(([re]) => re.test(row.name))?.[1]
  if (named) return named
  if (row.seedingIds.length) return "Seeding"
  if (row.productIds.length) return "Inputs"
  return null
}

export interface AgJob {
  id: string
  kind: JobKind
  name: string
  status: string
  parentId: string | null
  work: AgWork
  /** When it was to be done (plans) or was done (actuals), epoch ms. */
  from: number | null
  to: number | null
  products: number
  row: JobRow
}

const ms = (iso: string | null): number | null => {
  if (!iso) return null
  const t = new Date(iso).getTime()
  return Number.isFinite(t) ? t : null
}

export function toAgJob(row: JobRow): AgJob {
  const due = ms(row.dueAt)
  const started = ms(row.startedAt)
  const completed = ms(row.completedAt)
  const from =
    row.kind === "actual"
      ? (started ?? completed ?? due)
      : (due ?? started ?? completed)
  const to = row.kind === "actual" ? (completed ?? started ?? due) : from
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    status: row.status,
    parentId: row.parentId,
    work: agWorkOf(row),
    from,
    to: to !== null && from !== null ? Math.max(from, to) : to,
    products: row.productIds.length,
    row,
  }
}

/** A plan and everything recorded against it; or a lone actual. */
export interface AgThread {
  id: string
  work: AgWork
  /** Plans, recommendations and work orders, oldest first. */
  plans: AgJob[]
  actuals: AgJob[]
  /** True once there is an actual. */
  done: boolean
  /** When it happened (actuals), else when it was planned for. */
  from: number | null
  to: number | null
  title: string
}

/** Tie Agworld's jobs for a field into threads by their parent links. */
export function toThreads(jobs: AgJob[]): AgThread[] {
  const byId = new Map(jobs.map((j) => [j.id, j]))
  const rootOf = (j: AgJob): string => {
    let at = j
    for (let hops = 0; hops < 6; hops++) {
      const up = at.parentId ? byId.get(at.parentId) : undefined
      if (!up) break
      at = up
    }
    return at.id
  }
  const groups = new Map<string, AgJob[]>()
  for (const j of jobs) {
    const root = rootOf(j)
    groups.set(root, [...(groups.get(root) ?? []), j])
  }
  const byTime = (a: AgJob, b: AgJob) => (a.from ?? 0) - (b.from ?? 0)
  const out: AgThread[] = []
  for (const [id, members] of groups) {
    const actuals = members.filter((j) => j.kind === "actual").sort(byTime)
    const plans = members.filter((j) => j.kind !== "actual").sort(byTime)
    const dated = (actuals.length ? actuals : plans).filter(
      (j) => j.from !== null,
    )
    const lead = actuals[0] ?? byId.get(id) ?? plans[0]
    // A named kind of work beats "Inputs", which beats nothing.
    const works = [...actuals, ...plans].map((j) => j.work)
    const work =
      works.find((w) => w && w !== "Inputs") ??
      works.find((w) => w === "Inputs") ??
      null
    out.push({
      id,
      work,
      plans,
      actuals,
      done: actuals.length > 0,
      from: dated.length ? Math.min(...dated.map((j) => j.from!)) : null,
      to: dated.length ? Math.max(...dated.map((j) => j.to ?? j.from!)) : null,
      title: lead.name,
    })
  }
  return out.sort((a, b) => (a.from ?? 0) - (b.from ?? 0))
}

/**
 * How well a kind of AgSKAN work fits an Agworld job, as days added to the
 * gap between them. Null means they cannot be the same job.
 */
export function fit(
  agskan: Work,
  agworld: AgWork,
  guessed = false,
): number | null {
  if (agskan === "Support" || agskan === "Carting") return null
  if (agworld === agskan) return 0
  // An old trail 36 m wide could be a boom or a spreader: we only guessed.
  const wide: AgWork[] = ["Spraying", "Spreading"]
  if (guessed && wide.includes(agskan) && wide.includes(agworld)) return 1
  if (agworld === null || agskan === "Other work") return 2
  if (agworld === "Inputs")
    return agskan === "Spraying" || agskan === "Spreading"
      ? 0.5
      : agskan === "Seeding"
        ? 2
        : null
  // Hay is cut, raked and baled under whatever name the job was given.
  const hay: AgWork[] = ["Mowing", "Baling", "Swathing"]
  if (hay.includes(agskan) && hay.includes(agworld)) return 1
  return null
}

/** Days between two stretches of time; 0 when they overlap. */
export function gapDays(
  a0: number,
  a1: number,
  b0: number,
  b1: number,
): number {
  return Math.max(0, Math.max(a0, b0) - Math.min(a1, b1)) / DAY
}

/** An actual counts as the same job within this many days of the trails. */
export const DONE_WITHIN_DAYS = 7
/** A plan with no actual is taken as the plan for work within this many days. */
export const PLAN_WITHIN_DAYS = 21

export type Verdict =
  /** Agworld has an actual for it. */
  | "recorded"
  /** Agworld planned it; nothing recorded as done. */
  | "planned"
  /** Agworld has nothing. */
  | "missing"
  /** Not something Agworld records (a chaser bin). */
  | "aside"

export interface Parallel {
  job: FieldJob
  verdict: Verdict
  /** Nearest first. */
  threads: Array<{ thread: AgThread; gap: number }>
}

export interface Parallels {
  byJob: Map<string, Parallel>
  /** Each matched thread's AgSKAN job. */
  jobOfThread: Map<string, string>
  /** In Agworld with no trail to show for it. */
  agworldOnly: AgThread[]
  counts: Record<Verdict, number>
}

export function matchParallels(
  jobs: FieldJob[],
  threads: AgThread[],
): Parallels {
  const byJob = new Map<string, Parallel>(
    jobs.map((job) => [
      job.id,
      {
        job,
        verdict:
          job.work === "Carting" || job.work === "Support"
            ? "aside"
            : "missing",
        threads: [],
      },
    ]),
  )
  const jobOfThread = new Map<string, string>()
  const agworldOnly: AgThread[] = []

  for (const thread of threads) {
    if (thread.from === null) {
      agworldOnly.push(thread)
      continue
    }
    const limit = thread.done ? DONE_WITHIN_DAYS : PLAN_WITHIN_DAYS
    let best: { job: FieldJob; gap: number; score: number } | null = null
    for (const job of jobs) {
      const extra = fit(job.work, thread.work, job.guessed)
      if (extra === null) continue
      // Agworld often holds a date with no time: give the day its full length.
      const gap = gapDays(
        job.start,
        job.end,
        thread.from,
        (thread.to ?? thread.from) + DAY,
      )
      if (gap > limit) continue
      const score = gap + extra
      if (!best || score < best.score) best = { job, gap, score }
    }
    if (!best) {
      agworldOnly.push(thread)
      continue
    }
    byJob.get(best.job.id)!.threads.push({ thread, gap: best.gap })
    jobOfThread.set(thread.id, best.job.id)
  }

  const counts: Record<Verdict, number> = {
    recorded: 0,
    planned: 0,
    missing: 0,
    aside: 0,
  }
  for (const p of byJob.values()) {
    p.threads.sort(
      (a, b) => Number(b.thread.done) - Number(a.thread.done) || a.gap - b.gap,
    )
    if (p.threads.some((t) => t.thread.done)) p.verdict = "recorded"
    else if (p.threads.length) p.verdict = "planned"
    counts[p.verdict]++
  }
  return { byJob, jobOfThread, agworldOnly, counts }
}
