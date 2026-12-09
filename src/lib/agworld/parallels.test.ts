import { describe, expect, it } from "vitest"
import type { JobRow } from "./jobs"
import type { FieldJob, Work } from "./passes"
import {
  agWorkOf,
  fit,
  gapDays,
  matchParallels,
  toAgJob,
  toThreads,
} from "./parallels"

const DAY = 86_400_000
const at = (iso: string) => new Date(iso).getTime()

function row(over: Partial<JobRow> & { id: string; name: string }): JobRow {
  const kind = over.id.startsWith("ACT")
    ? "actual"
    : over.id.startsWith("WOR")
      ? "work_order"
      : "plan"
  return {
    kind,
    status: kind === "actual" ? "done" : "todo",
    dueAt: null,
    startedAt: null,
    completedAt: null,
    createdAt: null,
    updatedAt: null,
    number: null,
    tags: [],
    totalCost: null,
    costPerArea: null,
    parentId: null,
    fieldIds: [],
    productIds: [],
    seedingIds: [],
    operationIds: [],
    operatorIds: [],
    assetIds: [],
    weatherIds: [],
    problemIds: [],
    raw: null,
    ...over,
  }
}

function job(
  work: Work,
  start: string,
  end: string,
  guessed = false,
): FieldJob {
  return {
    id: `${work}-${at(start)}`,
    work,
    start: at(start),
    end: at(end),
    passes: [],
    people: [],
    arts: [],
    guessed,
    areaHa: 100,
    metres: 0,
    seconds: 0,
  }
}

describe("what kind of work an Agworld job is", () => {
  const blank = { seedingIds: [], productIds: [] }
  it("reads it from the name", () => {
    expect(agWorkOf({ ...blank, name: "Pre Emergent - Wheat" })).toBe(
      "Spraying",
    )
    expect(agWorkOf({ ...blank, name: "Prosulfocarb Post Em" })).toBe(
      "Spraying",
    )
    expect(agWorkOf({ ...blank, name: "Urea Spreading" })).toBe("Spreading")
    expect(agWorkOf({ ...blank, name: "Wheat Seeding (Wheat on Wheat)" })).toBe(
      "Seeding",
    )
    expect(agWorkOf({ ...blank, name: "Harvest 2026" })).toBe("Harvest")
  })
  it("falls back to what the job carries", () => {
    expect(
      agWorkOf({ name: "Paddock 4", seedingIds: ["s"], productIds: [] }),
    ).toBe("Seeding")
    expect(
      agWorkOf({ name: "Flexi N Top Up", seedingIds: [], productIds: ["p"] }),
    ).toBe("Inputs")
    expect(agWorkOf({ ...blank, name: "Paddock 4" })).toBeNull()
  })
})

describe("which kinds of work can be the same job", () => {
  it("matches like with like and never a chaser bin", () => {
    expect(fit("Seeding", "Seeding")).toBe(0)
    expect(fit("Seeding", "Harvest")).toBeNull()
    expect(fit("Carting", "Harvest")).toBeNull()
    expect(fit("Support", null)).toBeNull()
  })
  it("lets products with no named method be a spray or a spread", () => {
    expect(fit("Spraying", "Inputs")).toBe(0.5)
    expect(fit("Spreading", "Inputs")).toBe(0.5)
    expect(fit("Harvest", "Inputs")).toBeNull()
  })
  it("only lets a spray be a spread when the spray was a guess", () => {
    expect(fit("Spraying", "Spreading")).toBeNull()
    expect(fit("Spraying", "Spreading", true)).toBe(1)
  })
  it("measures the gap between two stretches of time", () => {
    expect(gapDays(0, 2 * DAY, DAY, 3 * DAY)).toBe(0)
    expect(gapDays(0, DAY, 3 * DAY, 4 * DAY)).toBe(2)
  })
})

describe("tying Agworld jobs into threads", () => {
  it("puts a plan, its work order and its actuals in one thread", () => {
    const threads = toThreads(
      [
        row({
          id: "PLN1",
          name: "Pre Emergent",
          dueAt: "2026-05-11",
          status: "closed_fully",
        }),
        row({
          id: "WOR1",
          name: "Pre Emergent",
          dueAt: "2026-05-11",
          parentId: "PLN1",
        }),
        row({
          id: "ACT1",
          name: "Pre Emergent",
          startedAt: "2026-05-10T01:00:00Z",
          completedAt: "2026-05-10T05:00:00Z",
          parentId: "WOR1",
        }),
        row({ id: "ACT2", name: "Urea Spreading", completedAt: "2026-06-17" }),
      ].map(toAgJob),
    )
    expect(threads).toHaveLength(2)
    expect(threads[0]).toMatchObject({
      id: "PLN1",
      done: true,
      work: "Spraying",
    })
    expect(threads[0].plans.map((p) => p.id)).toEqual(["PLN1", "WOR1"])
    expect(threads[0].actuals.map((a) => a.id)).toEqual(["ACT1"])
    // The thread sits where the work was done, not where it was planned.
    expect(threads[0].from).toBe(at("2026-05-10T01:00:00Z"))
    expect(threads[1]).toMatchObject({
      id: "ACT2",
      done: true,
      work: "Spreading",
    })
  })
})

describe("lining AgSKAN work up with Agworld", () => {
  const jobs = [
    job("Spraying", "2026-05-10T00:53:00Z", "2026-05-10T06:00:00Z", true),
    job("Seeding", "2026-05-10T02:00:00Z", "2026-05-11T09:00:00Z"),
    job("Spraying", "2026-06-22T02:00:00Z", "2026-06-22T03:00:00Z", true),
    job("Spraying", "2026-07-06T02:00:00Z", "2026-07-06T05:00:00Z", true),
    job("Harvest", "2026-12-06T02:00:00Z", "2026-12-07T09:00:00Z"),
    job("Carting", "2026-12-06T02:00:00Z", "2026-12-08T09:00:00Z"),
  ]
  const threads = toThreads(
    [
      row({ id: "PLN1", name: "Pre Emergent - Wheat", dueAt: "2026-05-11" }),
      row({
        id: "ACT1",
        name: "Pre Emergent - Wheat",
        completedAt: "2026-05-11",
        parentId: "PLN1",
      }),
      row({
        id: "ACT2",
        name: "Wheat Seeding",
        completedAt: "2026-05-12",
        seedingIds: ["s"],
      }),
      row({ id: "ACT3", name: "Urea Spreading", completedAt: "2026-06-17" }),
      row({ id: "PLN4", name: "Fungicide", dueAt: "2026-07-10" }),
      row({ id: "ACT5", name: "Lime", completedAt: "2026-02-01" }),
      row({ id: "PLN6", name: "Harvest", dueAt: "2026-09-01" }),
    ].map(toAgJob),
  )
  const par = matchParallels(jobs, threads)
  const verdict = (i: number) => par.byJob.get(jobs[i].id)!.verdict
  const first = (i: number) => par.byJob.get(jobs[i].id)!.threads[0]?.thread.id

  it("finds the actual for work done the same days", () => {
    expect([verdict(0), first(0)]).toEqual(["recorded", "PLN1"])
    expect([verdict(1), first(1)]).toEqual(["recorded", "ACT2"])
  })
  it("takes a spreading record a few days off for a guessed spray", () => {
    expect([verdict(2), first(2)]).toEqual(["recorded", "ACT3"])
    expect(par.byJob.get(jobs[2].id)!.threads[0].gap).toBeGreaterThan(3)
  })
  it("says when Agworld only planned it", () => {
    expect([verdict(3), first(3)]).toEqual(["planned", "PLN4"])
  })
  it("says when Agworld has nothing, and leaves the chaser bin aside", () => {
    expect(verdict(4)).toBe("missing")
    expect(verdict(5)).toBe("aside")
  })
  it("lists what Agworld has with no trail near it", () => {
    expect(par.agworldOnly.map((t) => t.id)).toEqual(["ACT5", "PLN6"])
    expect(par.counts).toEqual({
      recorded: 3,
      planned: 1,
      missing: 1,
      aside: 1,
    })
    expect(par.jobOfThread.get("PLN1")).toBe(jobs[0].id)
  })
})
