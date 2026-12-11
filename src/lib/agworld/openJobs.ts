// src/lib/agworld/openJobs.ts
// The jobs a crew could pick up: Agworld's open plans and work orders, for
// the whole farm or for one paddock, the earliest due first. With `demo` on
// it is the stand-in season instead (see demoSeason.ts). Read-only.

import type { AgworldAccount } from "$lib/api/agworldApi"
import { agGet, agListAll, growerPath } from "./client"
import { demoSeason } from "./demoSeason"
import { JOB_KINDS, OPEN_STATUSES, byDue, scalar, type JobKind } from "./format"
import {
  listJobs,
  loadFieldJobs,
  loadSeasons,
  toJobRow,
  type JobRow,
  type Season,
} from "./jobs"

const KINDS: JobKind[] = ["plan", "work_order"]

export interface OpenJobs {
  ok: boolean
  rows: JobRow[]
  /** True when a list was cut short, so some jobs are missing. */
  partial: boolean
  /** The season a stand-in list was copied from. */
  copiedFrom: Season | null
  error?: string
}

const none = (error?: string): OpenJobs => ({
  ok: false,
  rows: [],
  partial: false,
  copiedFrom: null,
  error,
})

/**
 * The seasons a stand-in could be copied from, the likeliest first: the one
 * under way on `today`, then the ones before it. A season yet to start has
 * nothing in it worth copying.
 */
export function seasonsToCopy(seasons: Season[], today: string): Season[] {
  return seasons
    .filter((s) => s.id && (!s.from || s.from <= today))
    .sort((a, b) => b.year - a.year || b.from.localeCompare(a.from))
}

const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10)

/** Every open plan and work order on the account. */
export async function loadOpenJobs(account: AgworldAccount): Promise<OpenJobs> {
  const lists = await Promise.all(
    KINDS.flatMap((kind) =>
      OPEN_STATUSES.map((status) =>
        listJobs(account, { kind, status, size: 100 }),
      ),
    ),
  )
  const good = lists.filter((list) => list.ok)
  if (!good.length) return none(lists[0]?.error)
  return {
    ok: true,
    rows: unique(good.flatMap((list) => list.rows)).sort(byDue),
    partial:
      good.length < lists.length ||
      good.some((l) => l.total !== null && l.total > l.rows.length),
    copiedFrom: null,
  }
}

/** One season's plans and work orders, whatever became of them. */
async function loadSeasonJobs(account: AgworldAccount, season: Season) {
  const lists = await Promise.all(
    KINDS.map((kind) =>
      agListAll(
        account,
        growerPath(account, JOB_KINDS[kind].path),
        { "filter[season_id]": season.id, sort: "due_at" },
        { maxPages: 5 },
      ),
    ),
  )
  return {
    ok: lists.some((list) => list.ok),
    rows: unique(lists.flatMap((list) => list.rows.map(toJobRow))),
    partial: lists.some((list) => !list.ok || list.partial),
    error: lists.find((list) => !list.ok)?.error,
  }
}

/**
 * The stand-in season: the newest season that has any plans or work orders,
 * copied a year on and open again.
 */
export async function loadStandInJobs(
  account: AgworldAccount,
  now: number = Date.now(),
): Promise<OpenJobs> {
  const seasons = seasonsToCopy(await loadSeasons(account), isoDay(now))
  if (!seasons.length) return none("Agworld has no season to copy")
  let last: Awaited<ReturnType<typeof loadSeasonJobs>> | null = null
  for (const season of seasons.slice(0, 3)) {
    last = await loadSeasonJobs(account, season)
    if (!last.ok) continue
    const rows = demoSeason(last.rows)
    if (rows.length)
      return { ok: true, rows, partial: last.partial, copiedFrom: season }
  }
  if (last && !last.ok) return none(last.error)
  return { ok: true, rows: [], partial: false, copiedFrom: null }
}

/**
 * The open plans and work orders on one Agworld field (FLD-…), or its share
 * of the stand-in season.
 */
export async function loadPaddockJobs(
  account: AgworldAccount,
  fieldId: string,
  copyFrom: Season | null,
  now: number = Date.now(),
): Promise<OpenJobs> {
  if (copyFrom) {
    const noon = (day: string) => Date.parse(day + "T12:00:00Z")
    const got = await loadFieldJobs(
      account,
      fieldId,
      copyFrom.from ? noon(copyFrom.from) : null,
      copyFrom.to ? noon(copyFrom.to) : null,
      KINDS,
    )
    if (!got.ok) return none(got.error)
    return {
      ok: true,
      rows: demoSeason(got.rows),
      partial: got.partial,
      copiedFrom: copyFrom,
    }
  }
  // Open work hangs off this season's boundary or the next one's; a year
  // back is far enough to catch a job that has run late.
  const got = await loadFieldJobs(
    account,
    fieldId,
    now - 365 * 86_400_000,
    null,
    KINDS,
  )
  if (!got.ok) return none(got.error)
  return {
    ok: true,
    rows: got.rows
      .filter((row) => OPEN_STATUSES.includes(row.status))
      .sort(byDue),
    partial: got.partial,
    copiedFrom: null,
  }
}

function unique(rows: JobRow[]): JobRow[] {
  const seen = new Set<string>()
  return rows.filter((row) => !seen.has(row.id) && !!seen.add(row.id))
}

export interface JobPlace {
  /** The first paddock's name. */
  name: string
  /** How many more paddocks the job is on. */
  more: number
  /** Hectares on that first paddock. */
  area: number | null
}

/** Where a job is, for its row in a list: one small call, kept by the client. */
export async function loadJobPlace(
  account: AgworldAccount,
  row: JobRow,
): Promise<JobPlace | null> {
  const first = row.fieldIds[0]
  if (!first) return null
  const r = await agGet(
    account,
    growerPath(account, `/activity-fields/${first}`),
  )
  if (!r.ok) return null
  const a = r.json?.data?.attributes ?? {}
  return {
    name: String(a.name ?? ""),
    more: row.fieldIds.length - 1,
    area: scalar(a.area),
  }
}
