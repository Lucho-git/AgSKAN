import { describe, expect, it } from "vitest"
import { compare, inputDiffs } from "./differences"
import type { JobFull, JobRow } from "./jobs"
import { toAgJob } from "./parallels"
import type { WorkReport } from "./workReport"

const local = (d: number, h = 0, m = 0) =>
  new Date(2026, 5, d, h, m).toISOString()

function row(over: Partial<JobRow> & { id: string }): JobRow {
  return {
    kind: over.id.startsWith("ACT") ? "actual" : "plan",
    name: "Grass spray",
    status: "done",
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

const line = (name: string, rate: number, cost: number | null = null) => ({
  id: name + rate,
  kind: "product" as const,
  name,
  rate: { scalar: rate, units: "L/ha" },
  mixMethod: "per_area",
  total: null,
  unitCost: null,
  totalCost: cost === null ? null : { scalar: cost, units: "dollar" },
  sortOrder: 0,
  refId: "PRD-" + name,
  refType: "products",
  raw: null,
})

function full(r: JobRow, over: Partial<JobFull> = {}): JobFull {
  return {
    row: r,
    resource: null,
    area: { scalar: 100, units: "ha" },
    comments: null,
    spray: [],
    costs: [],
    fields: [],
    lines: [],
    operators: [],
    assets: [],
    weather: [],
    problems: [],
    parent: null,
    children: [],
    missing: 0,
    ...over,
  }
}

function report(over: Record<string, unknown> = {}): WorkReport {
  return {
    work: "Spraying",
    start: new Date(2026, 5, 14, 8).getTime(),
    end: new Date(2026, 5, 14, 12).getTime(),
    stages: [],
    crew: [{ name: "Sam Example", areaHa: 101 }],
    ground: { coveredHa: 99, overlapShare: 0.1 },
    path: { metres: 42_000 },
    ...over,
  } as unknown as WorkReport
}

const ask = (
  o: Partial<Parameters<typeof compare>[0]> & { report?: WorkReport },
) =>
  compare({
    report: report(),
    plan: null,
    planFull: null,
    actuals: [],
    actualFulls: [],
    machines: ["Sprayer 36 m"],
    weather: "18° · SW 12 km/h",
    ...o,
  })
const rowOf = (c: ReturnType<typeof compare>, id: string) =>
  c.rows.find((r) => r.id === id)!

describe("a plan's inputs against what was recorded", () => {
  const ha = { scalar: 100, units: "ha" }
  it("tells the same rate from a changed one, an added one and a dropped one", () => {
    const diffs = inputDiffs(
      [{ area: ha, lines: [line("A", 0.5), line("B", 1), line("C", 2)] }],
      [{ area: ha, lines: [line("A", 0.51), line("B", 1.5), line("D", 0.2)] }],
    )
    expect(diffs.map((d) => [d.name, d.state])).toEqual([
      ["A", "same"],
      ["B", "rate"],
      ["D", "added"],
      ["C", "dropped"],
    ])
    expect(diffs[1]).toMatchObject({
      planned: { scalar: 1 },
      recorded: { scalar: 1.5 },
    })
    expect(diffs[3].recorded).toBeNull()
  })

  it("does not compare a rate in other units", () => {
    const other = { ...line("A", 500), rate: { scalar: 500, units: "mL/ha" } }
    const diffs = inputDiffs(
      [{ area: ha, lines: [line("A", 0.5)] }],
      [{ area: ha, lines: [other] }],
    )
    expect(diffs).toHaveLength(1)
    expect(diffs[0].state).toBe("units")
  })
})

describe("plan, actual and AgSKAN side by side", () => {
  it("agrees when the records and the trails say the same", () => {
    const p = row({
      id: "PLN-1",
      dueAt: local(15),
      totalCost: { scalar: 1000, units: "dollar" },
    })
    const a = row({
      id: "ACT-1",
      startedAt: local(14, 8),
      completedAt: local(14, 12),
      totalCost: { scalar: 1020, units: "dollar" },
    })
    const c = ask({
      plan: toAgJob(p),
      planFull: full(p, { lines: [line("A", 0.5)] }),
      actuals: [toAgJob(a)],
      actualFulls: [
        full(a, {
          lines: [line("A", 0.5)],
          operators: [{ id: "o", name: "Sam", userId: null }],
          assets: [{ id: "x", name: "Sprayer", assetId: null }],
          weather: [{}],
        }),
      ],
    })
    expect(c.hasPlan && c.hasActual).toBe(true)
    expect(c.differs).toBe(0)
    expect(rowOf(c, "when").tone).toBe("same")
    expect(rowOf(c, "area").tone).toBe("same")
    expect(rowOf(c, "who").tone).toBe("same")
    expect(rowOf(c, "inputs").tone).toBe("same")
    expect(rowOf(c, "cost").tone).toBe("same")
    // Only the path is AgSKAN's alone.
    expect(c.adds).toBe(1)
    expect(rowOf(c, "path").tone).toBe("adds")
  })

  it("picks out what differs", () => {
    const p = row({
      id: "PLN-1",
      dueAt: local(10),
      totalCost: { scalar: 1000, units: "dollar" },
    })
    const a = row({
      id: "ACT-1",
      startedAt: local(16),
      completedAt: local(16),
      totalCost: { scalar: 1400, units: "dollar" },
    })
    const c = ask({
      plan: toAgJob(p),
      planFull: full(p, { lines: [line("A", 0.5), line("B", 1)] }),
      actuals: [toAgJob(a)],
      actualFulls: [
        full(a, {
          area: { scalar: 120, units: "ha" },
          lines: [line("A", 0.8)],
          operators: [{ id: "o", name: "Alex Other", userId: null }],
        }),
      ],
    })
    expect(rowOf(c, "when")).toMatchObject({
      tone: "differs",
      note: "Dates differ",
    })
    expect(rowOf(c, "area")).toMatchObject({
      tone: "differs",
      note: "Trails cover 21 ha less than recorded",
    })
    expect(rowOf(c, "who")).toMatchObject({
      tone: "differs",
      note: "Names differ",
    })
    expect(rowOf(c, "inputs")).toMatchObject({
      tone: "differs",
      note: "1 rate changed, 1 dropped",
    })
    expect(rowOf(c, "cost").note).toBe("$400 over the plan")
    expect(c.differs).toBe(5)
    expect(c.inputs.map((x) => x.state)).toEqual(["rate", "dropped"])
  })

  it("says what only AgSKAN has when the actual is bare", () => {
    const a = row({
      id: "ACT-1",
      startedAt: local(14),
      completedAt: local(14),
    })
    const c = ask({
      actuals: [toAgJob(a)],
      actualFulls: [full(a, { area: null })],
    })
    expect(c.hasPlan).toBe(false)
    expect(rowOf(c, "when")).toMatchObject({
      tone: "adds",
      note: "AgSKAN adds the times",
    })
    for (const id of ["area", "who", "machine", "weather", "path"])
      expect(rowOf(c, id).tone).toBe("adds")
    expect(rowOf(c, "who").actual).toBe("Not recorded")
    expect(c.rows.some((r) => r.id === "cost")).toBe(false)
  })

  it("sets a job with only a plan against the plan", () => {
    const p = row({ id: "PLN-1", dueAt: local(12) })
    const c = ask({
      plan: toAgJob(p),
      planFull: full(p, { area: { scalar: 150, units: "ha" } }),
    })
    expect(rowOf(c, "when").note).toBe("Finished 2 days after it was due")
    expect(rowOf(c, "area").note).toBe("Trails cover 51 ha less than planned")
    expect(rowOf(c, "area").actual).toBe("–")
  })

  it("waits for records still being read", () => {
    const a = row({ id: "ACT-1", startedAt: local(14), completedAt: local(14) })
    const c = ask({ actuals: [toAgJob(a)], actualFulls: [] })
    expect(rowOf(c, "area")).toMatchObject({ actual: "Reading…", tone: "" })
    expect(rowOf(c, "who").tone).toBe("")
  })

  it("covers a job done in parts by several actuals", () => {
    const a1 = row({
      id: "ACT-1",
      startedAt: local(14),
      completedAt: local(16),
    })
    const a2 = row({
      id: "ACT-2",
      startedAt: local(20),
      completedAt: local(20),
    })
    const c = ask({
      report: report({
        start: new Date(2026, 5, 14, 8).getTime(),
        end: new Date(2026, 5, 20, 15).getTime(),
        stages: [
          { start: new Date(2026, 5, 14, 8).getTime() },
          { start: new Date(2026, 5, 20, 9).getTime() },
        ],
      }),
      actuals: [toAgJob(a1), toAgJob(a2)],
      actualFulls: [
        full(a1, { area: { scalar: 60, units: "ha" } }),
        full(a2, { area: { scalar: 40, units: "ha" } }),
      ],
    })
    expect(rowOf(c, "when").tone).toBe("adds")
    expect(rowOf(c, "when").actual).toMatch(/^2 actuals: /)
    expect(rowOf(c, "when").agskan).toMatch(/^2 parts: /)
    expect(rowOf(c, "area")).toMatchObject({ actual: "100 ha", tone: "same" })
  })
})
