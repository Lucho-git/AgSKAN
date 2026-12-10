// src/lib/agworld/jobClaims.ts
// Who has an Agworld job. Agworld cannot be written to with the stored key,
// so taking a job or giving it to someone is kept on the AgSKAN side
// (`agworld_job_claims`), one row a job a map. This file is the logic only:
// no reads or writes.

import { isDemoId } from "./demoSeason"

export interface JobClaim {
  id: string
  /** The Agworld id (PLN-…, WOR-…), or its stand-in (DEMO-PLN-…). */
  jobId: string
  demo: boolean
  /** What the job was called and when it was due, as last seen in Agworld. */
  jobName: string
  jobKind: "plan" | "work_order"
  dueAt: string | null
  /** Who has it now. Null once it has been handed back. */
  holderId: string | null
  holderName: string | null
  givenBy: string
  givenByName: string | null
  /** When the holder said they are on it (at once, if they took it themselves). */
  acceptedAt: number | null
  doneAt: number | null
  updatedAt: number
}

export function claimFromRow(row: any): JobClaim {
  const time = (v: unknown) => (v ? Date.parse(String(v)) : null)
  const jobId = String(row.job_id)
  return {
    id: String(row.id),
    jobId,
    demo: row.demo === true || isDemoId(jobId),
    jobName: String(row.job_name ?? ""),
    jobKind: row.job_kind === "work_order" ? "work_order" : "plan",
    dueAt: row.due_at ?? null,
    holderId: row.holder_id ? String(row.holder_id) : null,
    holderName: row.holder_name ?? null,
    givenBy: String(row.given_by ?? ""),
    givenByName: row.given_by_name ?? null,
    acceptedAt: time(row.accepted_at),
    doneAt: time(row.done_at),
    updatedAt: time(row.updated_at) ?? Date.now(),
  }
}

/**
 * Where a job stands for the person looking at it:
 * nobody has it, they have it, it has been given to them and waits for their
 * yes, or someone else has it (or has been given it).
 */
export type Holding = "free" | "mine" | "offered" | "theirs"

export function holding(
  claim: JobClaim | null | undefined,
  me: string,
): Holding {
  if (!claim || !claim.holderId) return "free"
  if (claim.holderId !== me) return "theirs"
  return claim.acceptedAt ? "mine" : "offered"
}

const first = (name: string | null | undefined) =>
  (name ?? "").trim().split(/\s+/)[0] || "Someone"

/** The line under a job: "Yours", "Given to you", "Sam is on it", "Given to Sam". */
export function holderWords(
  claim: JobClaim | null | undefined,
  me: string,
): string {
  switch (holding(claim, me)) {
    case "free":
      return ""
    case "mine":
      return "Yours"
    case "offered":
      return "Given to you"
    default:
      return claim?.acceptedAt
        ? `${first(claim.holderName)} is on it`
        : `Given to ${first(claim?.holderName)}`
  }
}

/**
 * Who may move a job on: whoever has it, whoever gave it, the farm's owner,
 * and anyone at all while nobody has it. (The database holds the same line.)
 */
export function canChange(
  claim: JobClaim | null | undefined,
  me: string,
  owner: boolean,
): boolean {
  if (!claim || !claim.holderId) return true
  return owner || claim.holderId === me || claim.givenBy === me
}

/** Jobs this person has, or has been given and not yet said yes to. */
export function mineOf(claims: JobClaim[], me: string): JobClaim[] {
  return claims.filter((claim) => claim.holderId === me && !claim.doneAt)
}

/** How many wait on this person's yes: the number on the Jobs tile. */
export function waitingOn(claims: JobClaim[], me: string): number {
  return claims.filter((claim) => holding(claim, me) === "offered").length
}

export function claimsByJob(claims: JobClaim[]): Map<string, JobClaim> {
  return new Map(claims.map((claim) => [claim.jobId, claim]))
}

const DAY = 86_400_000

/**
 * When a job is due, said short: "Today", "Tomorrow", "Fri 14 May",
 * "3 Mar 2028" in another year, "2 days late", and the date again for one
 * more than a month late. `late` marks one overdue.
 */
export function dueWords(
  iso: string | null | undefined,
  now: number = Date.now(),
): { text: string; late: boolean } {
  if (!iso) return { text: "No date", late: false }
  const due = new Date(iso)
  if (Number.isNaN(due.getTime())) return { text: "No date", late: false }
  const start = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((start(due) - start(new Date(now))) / DAY)
  if (days === 0) return { text: "Today", late: false }
  if (days === 1) return { text: "Tomorrow", late: false }
  if (days < -30)
    return {
      text: due.toLocaleDateString("en-AU", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
      late: true,
    }
  if (days < 0)
    return {
      text: days === -1 ? "1 day late" : `${-days} days late`,
      late: true,
    }
  const sameYear = due.getFullYear() === new Date(now).getFullYear()
  return {
    text: due.toLocaleDateString(
      "en-AU",
      sameYear && days < 7
        ? { weekday: "short", day: "numeric", month: "short" }
        : sameYear
          ? { day: "numeric", month: "short" }
          : { day: "numeric", month: "short", year: "numeric" },
    ),
    late: false,
  }
}
