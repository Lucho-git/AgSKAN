// src/lib/agworld/demoSeason.ts
// A stand-in season for trying the jobs screens when a farm has nothing open
// in Agworld: last season's plans and work orders, handed back a year on and
// open again. Nothing is written anywhere. The copies exist only in memory,
// each under the real job's id with a prefix, so the real job's fields and
// lines can still be read for it.

import { byDue, kindOfId } from "./format"
import type { JobFull, JobRow } from "./jobs"

export const DEMO_PREFIX = "DEMO-"

export function isDemoId(id: string | null | undefined): boolean {
  return !!id && id.startsWith(DEMO_PREFIX)
}

export function demoId(id: string): string {
  return isDemoId(id) ? id : DEMO_PREFIX + id
}

/** The Agworld id a demo id stands for (any other id comes back as it is). */
export function realId(id: string): string {
  return isDemoId(id) ? id.slice(DEMO_PREFIX.length) : id
}

/**
 * The same day and time, `years` on. 29 February lands on the 28th. Works on
 * the text of the date so the time of day and its offset are left alone.
 */
export function shiftYears(
  iso: string | null | undefined,
  years: number,
): string | null {
  if (!iso) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})(.*)$/.exec(iso)
  if (!m) return null
  const year = Number(m[1]) + years
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const day = m[2] === "02" && m[3] === "29" && !leap ? "28" : m[3]
  return `${String(year).padStart(4, "0")}-${m[2]}-${day}${m[4]}`
}

const COPIED = ["plan", "work_order"]

/** One job as it would stand at the start of the stand-in season. */
export function demoRow(row: JobRow, years = 1): JobRow {
  return {
    ...row,
    id: demoId(row.id),
    status: "todo",
    dueAt: shiftYears(row.dueAt, years),
    startedAt: null,
    completedAt: null,
    createdAt: shiftYears(row.createdAt, years),
    updatedAt: shiftYears(row.updatedAt, years),
    parentId:
      row.parentId && COPIED.includes(kindOfId(row.parentId) ?? "")
        ? demoId(row.parentId)
        : null,
  }
}

/**
 * A season's jobs as next season's to-do list: its plans and work orders
 * (not what was recorded, and not what was thrown away), a year on, open,
 * the earliest due first.
 */
export function demoSeason(rows: JobRow[], years = 1): JobRow[] {
  const seen = new Set<string>()
  const out: JobRow[] = []
  for (const row of rows) {
    if (!COPIED.includes(row.kind)) continue
    if (row.status === "closed_discarded") continue
    if (isDemoId(row.id) || seen.has(row.id)) continue
    seen.add(row.id)
    out.push(demoRow(row, years))
  }
  return out.sort(byDue)
}

/**
 * A real job, read in full, as its stand-in: the same paddocks, areas and
 * lines, with nothing recorded against it yet.
 */
export function demoJob(full: JobFull, years = 1): JobFull {
  return {
    ...full,
    row: demoRow(full.row, years),
    parent:
      full.parent && COPIED.includes(full.parent.kind)
        ? demoRow(full.parent, years)
        : null,
    children: [],
    weather: [],
  }
}
