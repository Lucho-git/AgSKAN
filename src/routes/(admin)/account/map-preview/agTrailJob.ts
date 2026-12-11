/**
 * A trail and the Agworld job it is doing: the reading that goes with the
 * working-out in `$lib/agworld/trailJobs`.
 *
 * Before a trail starts, the job this machine is most likely here to do:
 * the closest paddock with an open job of the machine's kind, the earliest
 * due first. When it ends, the ground it covered in each paddock set
 * against that paddock's plan.
 *
 * Agworld is only read. What a trail puts against a job is kept on this
 * device (see the page), so it is a trial of the idea and no more.
 */
import type { AgworldAccount } from "$lib/api/agworldApi"
import { loadFieldLinks, type FieldLinks } from "$lib/agworld/agskan"
import {
  loadJob,
  type JobFull,
  type JobRow,
  type Season,
} from "$lib/agworld/jobs"
import { loadPaddockJobs, loadStandInJobs } from "$lib/agworld/openJobs"
import { agWorkOf } from "$lib/agworld/parallels"
import type { Work } from "$lib/agworld/passes"
import {
  NEAR_METRES,
  coveredGround,
  jobsFor,
  metresTo,
  mixOf,
  sameJobOn,
  toActual,
  type ActualRow,
  type Ground,
  type LngLat,
  type TrailInput,
} from "$lib/agworld/trailJobs"

/** How many of the closest paddocks are asked about before giving up. */
const TRY_PADDOCKS = 4

const linksOf = new Map<string, Promise<FieldLinks>>()
function links(account: AgworldAccount) {
  let got = linksOf.get(account.id)
  if (!got) {
    got = loadFieldLinks(account)
    linksOf.set(account.id, got)
    // (A failed read is asked for again next time.)
    got.then(
      (l) => l.error && linksOf.delete(account.id),
      () => linksOf.delete(account.id),
    )
  }
  return got
}

/** The season the stand-in jobs are copied from; null when there is none. */
async function standIn(account: AgworldAccount): Promise<Season | null> {
  const got = await loadStandInJobs(account)
  return got.ok ? got.copiedFrom : null
}

async function jobsOn(
  account: AgworldAccount,
  demo: boolean,
  groundId: string,
): Promise<{ rows: JobRow[]; boundaryId: string | null } | null> {
  const link = (await links(account)).byAgskanField.get(groundId)
  if (!link?.agworldFieldId) return null
  const season = demo ? await standIn(account) : null
  // (No season to copy: the real jobs must not stand in for the stand-in.)
  if (demo && !season) return null
  const got = await loadPaddockJobs(account, link.agworldFieldId, season)
  return got.ok ? { rows: got.rows, boundaryId: link.boundaryId } : null
}

export interface JobPick {
  /** The paddock the jobs are on; the closest one when there are none. */
  ground: Ground | null
  /** Its open jobs this machine could be doing, the earliest due first. */
  rows: JobRow[]
}

/** The jobs this machine is most likely here to do. */
export async function pickJobs(
  account: AgworldAccount,
  demo: boolean,
  at: LngLat,
  grounds: Ground[],
  work: Work,
): Promise<JobPick> {
  const near = grounds
    .map((ground) => ({ ground, metres: metresTo(at, ground) }))
    .filter((g) => g.metres <= NEAR_METRES)
    .sort((a, b) => a.metres - b.metres)
    .slice(0, TRY_PADDOCKS)
  for (const { ground } of near) {
    const got = await jobsOn(account, demo, ground.id)
    const rows = got ? jobsFor(got.rows, work) : []
    if (rows.length) return { ground, rows }
  }
  return { ground: near[0]?.ground ?? null, rows: [] }
}

/** What agreeing to a job gives the trail: the kind of work and the mix. */
export function inputOf(
  full: JobFull,
  ground: Ground,
  machine: Work,
  now: number = Date.now(),
): TrailInput {
  const named = agWorkOf(full.row)
  return {
    jobId: full.row.id,
    jobName: full.row.name,
    work: named && named !== "Inputs" ? named : machine,
    mix: mixOf(full),
    groundId: ground.id,
    paddock: ground.name,
    trailId: null,
    at: now,
  }
}

/**
 * What the trail has done so far, a paddock at a time, against the plan
 * its input fills there. A paddock with no such plan is ground on its own.
 */
export async function summarise(
  account: AgworldAccount,
  demo: boolean,
  input: TrailInput,
  points: Array<{ at: LngLat; t: number }>,
  swath: number,
  grounds: Ground[],
): Promise<ActualRow[]> {
  const covered = coveredGround(points, swath, grounds)
  if (!covered.size) return []
  const [agreed, all] = await Promise.all([
    loadJob(account, input.jobId),
    links(account),
  ])
  const rows: ActualRow[] = []
  for (const [groundId, ha] of covered) {
    const ground = grounds.find((g) => g.id === groundId)
    if (!ground) continue
    const boundaryId = all.byAgskanField.get(groundId)?.boundaryId ?? null
    // The agreed job itself, where it is on this paddock too.
    const onIt =
      !!agreed &&
      (groundId === input.groundId ||
        (!!boundaryId &&
          agreed.fields.some((f) => f.boundaryId === boundaryId)))
    if (onIt) {
      rows.push(toActual(ground, ha, agreed, boundaryId))
      continue
    }
    // Otherwise this paddock's own job of the same name.
    const here = await jobsOn(account, demo, groundId)
    const same = here ? sameJobOn(here.rows, input) : null
    const full = same ? await loadJob(account, same.id) : null
    rows.push(toActual(ground, ha, full, boundaryId))
  }
  return rows
}
