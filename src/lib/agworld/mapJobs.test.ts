import { describe, expect, it } from "vitest"
import {
  DEMO_PREFIX,
  demoId,
  demoJob,
  demoRow,
  demoSeason,
  isDemoId,
  realId,
  shiftYears,
} from "./demoSeason"
import { byDue } from "./format"
import {
  canChange,
  claimFromRow,
  claimsByJob,
  dueWords,
  holderWords,
  holding,
  mineOf,
  waitingOn,
  type JobClaim,
} from "./jobClaims"
import { toJobRow, type JobFull, type JobRow, type Season } from "./jobs"
import { seasonsToCopy } from "./openJobs"

// Made-up jobs: nothing here is a real farm's.
function resource(
  id: string,
  attrs: Record<string, unknown> = {},
  parent: string | null = null,
) {
  return {
    id,
    type: id.startsWith("WOR") ? "work-orders" : "plans",
    attributes: {
      name: `Job ${id}`,
      status: "closed_fully",
      due_at: "2026-05-14T00:00:00.000+08:00",
      created_at: "2026-03-02T09:30:00.000+08:00",
      updated_at: "2026-06-01T10:00:00.000+08:00",
      ...attrs,
    },
    relationships: {
      fields: { data: [{ id: "AFD-1", type: "activity-fields" }] },
      product_applications: { data: [{ id: "APA-1" }, { id: "APA-2" }] },
      ...(parent ? { parent_activity: { data: { id: parent } } } : {}),
    },
  }
}
const row = (
  id: string,
  attrs: Record<string, unknown> = {},
  parent: string | null = null,
): JobRow => toJobRow(resource(id, attrs, parent))

describe("demo ids", () => {
  it("wraps and unwraps an Agworld id", () => {
    expect(demoId("PLN-ab12")).toBe(DEMO_PREFIX + "PLN-ab12")
    expect(realId(demoId("PLN-ab12"))).toBe("PLN-ab12")
    expect(isDemoId(demoId("WOR-9"))).toBe(true)
  })
  it("leaves a real id alone and never wraps twice", () => {
    expect(isDemoId("PLN-ab12")).toBe(false)
    expect(isDemoId(null)).toBe(false)
    expect(realId("PLN-ab12")).toBe("PLN-ab12")
    expect(demoId(demoId("PLN-ab12"))).toBe(demoId("PLN-ab12"))
  })
})

describe("a date a year on", () => {
  it("keeps the day, the time and the offset", () => {
    expect(shiftYears("2026-05-14T07:15:00.000+08:00", 1)).toBe(
      "2027-05-14T07:15:00.000+08:00",
    )
    expect(shiftYears("2026-12-31", 1)).toBe("2027-12-31")
  })
  it("puts 29 February on the 28th outside a leap year", () => {
    expect(shiftYears("2028-02-29T00:00:00Z", 1)).toBe("2029-02-28T00:00:00Z")
    expect(shiftYears("2024-02-29", 4)).toBe("2028-02-29")
  })
  it("has nothing to say about no date or a bad one", () => {
    expect(shiftYears(null, 1)).toBeNull()
    expect(shiftYears("soon", 1)).toBeNull()
  })
})

describe("a stand-in job", () => {
  it("is the real job a year on, open, with nothing done", () => {
    const real = row("PLN-1", {
      status: "closed_fully",
      started_at: "2026-05-10T00:00:00Z",
      completed_at: "2026-05-12T00:00:00Z",
    })
    const copy = demoRow(real)
    expect(copy.id).toBe("DEMO-PLN-1")
    expect(copy.kind).toBe("plan")
    expect(copy.name).toBe(real.name)
    expect(copy.status).toBe("todo")
    expect(copy.dueAt).toBe("2027-05-14T00:00:00.000+08:00")
    expect(copy.startedAt).toBeNull()
    expect(copy.completedAt).toBeNull()
    // Its paddocks and lines are the real job's, so they can still be read.
    expect(copy.fieldIds).toEqual(real.fieldIds)
    expect(copy.productIds).toEqual(real.productIds)
    // The real row is not touched.
    expect(real.id).toBe("PLN-1")
    expect(real.status).toBe("closed_fully")
  })
  it("points at its plan's stand-in, and at nothing that is not copied", () => {
    expect(demoRow(row("WOR-2", {}, "PLN-1")).parentId).toBe("DEMO-PLN-1")
    expect(demoRow(row("PLN-3", {}, "REC-7")).parentId).toBeNull()
    expect(demoRow(row("PLN-4")).parentId).toBeNull()
  })
})

describe("a stand-in season", () => {
  const season = [
    row("PLN-late", { due_at: "2026-10-01T00:00:00Z", name: "Harvest" }),
    row("PLN-early", { due_at: "2026-04-20T00:00:00Z", name: "Seeding" }),
    row("WOR-mid", { due_at: "2026-07-03T00:00:00Z", status: "in_progress" }),
    row("PLN-binned", { status: "closed_discarded" }),
    row("PLN-undated", { due_at: null, name: "Some time" }),
    { ...row("ACT-1"), kind: "actual" as const },
    { ...row("REC-1"), kind: "recommendation" as const },
  ]
  const copy = demoSeason(season)

  it("copies plans and work orders, not what was recorded or thrown away", () => {
    expect(copy.map((r) => r.id)).toEqual([
      "DEMO-PLN-early",
      "DEMO-WOR-mid",
      "DEMO-PLN-late",
      "DEMO-PLN-undated",
    ])
  })
  it("lists the earliest due first, with no date last", () => {
    expect(copy.map((r) => r.dueAt?.slice(0, 10) ?? null)).toEqual([
      "2027-04-20",
      "2027-07-03",
      "2027-10-01",
      null,
    ])
  })
  it("leaves every one open", () => {
    expect(new Set(copy.map((r) => r.status))).toEqual(new Set(["todo"]))
  })
  it("copies a job once however often it is listed", () => {
    expect(demoSeason([...season, ...season])).toHaveLength(4)
    expect(demoSeason(copy)).toHaveLength(0)
  })
})

describe("a stand-in job in full", () => {
  it("keeps the paddocks and lines and drops what was recorded", () => {
    const full = {
      row: row("WOR-2", {}, "PLN-1"),
      fields: [{ id: "AFD-1", name: "North", area: 80 }],
      lines: [{ id: "APA-1", kind: "product", name: "Something", rate: null }],
      parent: row("PLN-1"),
      children: [{ ...row("ACT-5"), kind: "actual" as const }],
      weather: [{ id: "AWR-1" }],
      comments: "Mind the creek",
      missing: 0,
    } as unknown as JobFull
    const copy = demoJob(full)
    expect(copy.row.id).toBe("DEMO-WOR-2")
    expect(copy.row.status).toBe("todo")
    expect(copy.fields).toBe(full.fields)
    expect(copy.lines).toBe(full.lines)
    expect(copy.comments).toBe("Mind the creek")
    expect(copy.parent?.id).toBe("DEMO-PLN-1")
    expect(copy.children).toEqual([])
    expect(copy.weather).toEqual([])
  })
})

describe("earliest due first", () => {
  it("goes by the moment, not the text, across offsets", () => {
    const a = row("PLN-a", { due_at: "2027-05-14T00:30:00+08:00" })
    const b = row("PLN-b", { due_at: "2027-05-13T20:00:00Z" })
    // a is 16:30 UTC on the 13th, so it comes before b.
    expect([b, a].sort(byDue).map((r) => r.id)).toEqual(["PLN-a", "PLN-b"])
  })
  it("settles a tie by name", () => {
    const a = row("PLN-2", { name: "Barley" })
    const b = row("PLN-1", { name: "Canola" })
    expect([b, a].sort(byDue).map((r) => r.name)).toEqual(["Barley", "Canola"])
  })
})

describe("which season to copy", () => {
  const s = (year: number, from: string, to: string): Season => ({
    id: `SEA-${year}`,
    name: String(year),
    year,
    from,
    to,
  })
  const seasons = [
    s(2025, "2025-01-01", "2025-12-31"),
    s(2027, "2027-01-01", "2027-12-31"),
    s(2026, "2026-01-01", "2026-12-31"),
  ]
  it("is the one under way, then the ones before it", () => {
    expect(seasonsToCopy(seasons, "2026-12-11").map((x) => x.year)).toEqual([
      2026, 2025,
    ])
  })
  it("takes in a new season once it has started", () => {
    expect(seasonsToCopy(seasons, "2027-01-05").map((x) => x.year)).toEqual([
      2027, 2026, 2025,
    ])
  })
})

const ME = "user-me"
const SAM = "user-sam"
const claim = (over: Partial<JobClaim> = {}): JobClaim => ({
  id: "c1",
  jobId: "PLN-1",
  demo: false,
  jobName: "Seeding",
  jobKind: "plan",
  dueAt: null,
  holderId: SAM,
  holderName: "Sam Example",
  givenBy: ME,
  givenByName: "Me",
  acceptedAt: null,
  doneAt: null,
  updatedAt: 0,
  ...over,
})

describe("who has a job", () => {
  it("is nobody with no claim, or once it is handed back", () => {
    expect(holding(null, ME)).toBe("free")
    expect(holding(claim({ holderId: null }), ME)).toBe("free")
    expect(holderWords(null, ME)).toBe("")
  })
  it("is mine once I have said yes, and only offered before that", () => {
    expect(holding(claim({ holderId: ME }), ME)).toBe("offered")
    expect(holding(claim({ holderId: ME, acceptedAt: 5 }), ME)).toBe("mine")
    expect(holderWords(claim({ holderId: ME }), ME)).toBe("Given to you")
    expect(holderWords(claim({ holderId: ME, acceptedAt: 5 }), ME)).toBe(
      "Yours",
    )
  })
  it("names whoever else has it, by first name", () => {
    expect(holding(claim(), ME)).toBe("theirs")
    expect(holderWords(claim(), ME)).toBe("Given to Sam")
    expect(holderWords(claim({ acceptedAt: 5 }), ME)).toBe("Sam is on it")
    expect(holderWords(claim({ holderName: null }), ME)).toBe(
      "Given to Someone",
    )
  })
})

describe("who may move a job on", () => {
  it("is anyone while nobody has it", () => {
    expect(canChange(null, "user-x", false)).toBe(true)
    expect(canChange(claim({ holderId: null }), "user-x", false)).toBe(true)
  })
  it("is whoever has it, whoever gave it, and the owner", () => {
    expect(canChange(claim(), SAM, false)).toBe(true)
    expect(canChange(claim(), ME, false)).toBe(true)
    expect(canChange(claim(), "user-x", true)).toBe(true)
    expect(canChange(claim(), "user-x", false)).toBe(false)
  })
})

describe("my jobs", () => {
  const claims = [
    claim({ id: "a", jobId: "PLN-1", holderId: ME }),
    claim({ id: "b", jobId: "PLN-2", holderId: ME, acceptedAt: 5 }),
    claim({ id: "c", jobId: "PLN-3", holderId: ME, acceptedAt: 5, doneAt: 9 }),
    claim({ id: "d", jobId: "PLN-4" }),
  ]
  it("are the ones I hold that are not finished", () => {
    expect(mineOf(claims, ME).map((c) => c.id)).toEqual(["a", "b"])
  })
  it("count on the tile only while they wait for my yes", () => {
    expect(waitingOn(claims, ME)).toBe(1)
    expect(waitingOn(claims, SAM)).toBe(1)
  })
  it("are found by job", () => {
    expect(claimsByJob(claims).get("PLN-4")?.id).toBe("d")
  })
})

describe("a claim read from the table", () => {
  it("takes the row's shape", () => {
    const got = claimFromRow({
      id: "c9",
      job_id: "DEMO-WOR-2",
      demo: true,
      job_name: "Spraying",
      job_kind: "work_order",
      due_at: "2027-06-01T00:00:00Z",
      holder_id: SAM,
      holder_name: "Sam Example",
      given_by: ME,
      given_by_name: "Me",
      accepted_at: "2026-12-11T01:00:00Z",
      done_at: null,
      updated_at: "2026-12-11T01:00:00Z",
    })
    expect(got.jobId).toBe("DEMO-WOR-2")
    expect(got.demo).toBe(true)
    expect(got.jobKind).toBe("work_order")
    expect(got.holderId).toBe(SAM)
    expect(got.acceptedAt).toBe(Date.parse("2026-12-11T01:00:00Z"))
    expect(got.doneAt).toBeNull()
  })
  it("knows a stand-in by its id even if the flag is missing", () => {
    expect(claimFromRow({ id: "1", job_id: "DEMO-PLN-1" }).demo).toBe(true)
    expect(claimFromRow({ id: "1", job_id: "PLN-1" }).demo).toBe(false)
  })
})

describe("when a job is due", () => {
  const now = new Date(2026, 11, 11, 15, 0).getTime()
  const on = (y: number, m: number, d: number) =>
    new Date(y, m - 1, d, 9, 0).toISOString()
  it("says today and tomorrow", () => {
    expect(dueWords(on(2026, 12, 11), now)).toEqual({
      text: "Today",
      late: false,
    })
    expect(dueWords(on(2026, 12, 12), now).text).toBe("Tomorrow")
  })
  it("counts the days a job is late", () => {
    expect(dueWords(on(2026, 12, 10), now)).toEqual({
      text: "1 day late",
      late: true,
    })
    expect(dueWords(on(2026, 12, 1), now).text).toBe("10 days late")
    expect(dueWords(on(2024, 4, 9), now)).toEqual({
      text: "9 Apr 2024",
      late: true,
    })
  })
  it("gives the year only when it is another one", () => {
    expect(dueWords(on(2026, 12, 25), now).text).toBe("25 Dec")
    expect(dueWords(on(2027, 4, 20), now).text).toBe("20 Apr 2027")
  })
  it("names the day inside a week", () => {
    expect(dueWords(on(2026, 12, 14), now).text).toMatch(/^Mon,? 14 Dec$/)
  })
  it("copes with no date", () => {
    expect(dueWords(null, now).text).toBe("No date")
    expect(dueWords("soon", now).text).toBe("No date")
  })
})
