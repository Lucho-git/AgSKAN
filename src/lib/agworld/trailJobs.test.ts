import { describe, expect, it } from "vitest"
import { toJobRow, type JobFull, type JobLine, type JobRow } from "./jobs"
import {
  coveredGround,
  doneFor,
  haOf,
  jobsFor,
  machineWork,
  metresTo,
  mixOf,
  nearestGround,
  onGround,
  sameJobOn,
  suits,
  toActual,
  type Ground,
  type LngLat,
  type TrailActual,
  type TrailInput,
} from "./trailJobs"

// Made-up ground and jobs: nothing here is a real farm's.
const HOME: LngLat = [118, -32]
const east = (m: number) => m / (111_320 * Math.cos((-32 * Math.PI) / 180))
const north = (m: number) => m / 110_540
/** A point so many metres east and north of home. */
const at = (x: number, y: number): LngLat => [
  HOME[0] + east(x),
  HOME[1] + north(y),
]
/** A square paddock, its corner so far from home, so many metres a side. */
function square(id: string, x: number, y: number, side: number): Ground {
  const ring = [
    at(x, y),
    at(x + side, y),
    at(x + side, y + side),
    at(x, y + side),
  ]
  return {
    id,
    name: `Paddock ${id}`,
    ha: (side * side) / 10_000,
    polygons: [[ring]],
    bbox: [ring[0][0], ring[0][1], ring[2][0], ring[2][1]],
  }
}

const A = square("a", 0, 0, 1000) // 100 ha, at home
const B = square("b", 1200, 0, 500) // 25 ha, 200 m east of A
const FAR = square("far", 9000, 0, 500)

function job(
  id: string,
  name: string,
  due: string,
  has: { products?: number; seedings?: number; parent?: string } = {},
): JobRow {
  return toJobRow({
    id,
    attributes: { name, status: "todo", due_at: due },
    relationships: {
      product_applications: {
        data: Array.from({ length: has.products ?? 0 }, (_, i) => ({
          id: `APA-${i}`,
        })),
      },
      seedings: {
        data: Array.from({ length: has.seedings ?? 0 }, (_, i) => ({
          id: `ASD-${i}`,
        })),
      },
      ...(has.parent ? { parent_activity: { data: { id: has.parent } } } : {}),
    },
  })
}

const line = (
  name: string,
  rate: number,
  total: number,
  units = "L",
  more: Partial<JobLine> = {},
): JobLine => ({
  id: name,
  kind: "product",
  name,
  rate: { scalar: rate, units: `${units}/ha` },
  mixMethod: null,
  total: { scalar: total, units },
  unitCost: null,
  totalCost: null,
  sortOrder: null,
  refId: null,
  refType: null,
  raw: {},
  ...more,
})

function full(row: JobRow, areaHa: number, lines: JobLine[]): JobFull {
  return {
    row,
    resource: row.raw,
    area: { scalar: areaHa, units: "ha" },
    comments: null,
    spray: [],
    costs: [],
    fields: [
      {
        id: "AFL-1",
        name: "Paddock",
        area: areaHa,
        areaRatio: 1,
        boundaryId: "FBD-1",
        seasonId: null,
        raw: {},
      },
    ],
    lines,
    operators: [],
    assets: [],
    weather: [],
    problems: [],
    parent: null,
    children: [],
    missing: 0,
  }
}

describe("where the machine is", () => {
  it("knows ground it is standing on", () => {
    expect(onGround(at(500, 500), A)).toBe(true)
    expect(onGround(at(1100, 500), A)).toBe(false)
    expect(metresTo(at(500, 500), A)).toBe(0)
  })
  it("does not count a hole as the paddock's ground", () => {
    const holed: Ground = {
      ...A,
      polygons: [
        [
          A.polygons[0][0],
          [at(400, 400), at(600, 400), at(600, 600), at(400, 600)],
        ],
      ],
    }
    expect(onGround(at(500, 500), holed)).toBe(false)
    expect(onGround(at(200, 200), holed)).toBe(true)
  })
  it("measures to the nearest edge", () => {
    expect(metresTo(at(1100, 500), A)).toBeCloseTo(100, 0)
    expect(metresTo(at(1300, 1300), A)).toBeCloseTo(Math.hypot(300, 300), 0)
  })
  it("picks the paddock it is on over a closer-looking neighbour", () => {
    expect(nearestGround(at(990, 500), [B, A])?.ground.id).toBe("a")
  })
  it("picks the closest paddock from the track beside them", () => {
    expect(nearestGround(at(1150, 250), [A, B])?.ground.id).toBe("b")
    expect(nearestGround(at(1050, 250), [A, B])?.ground.id).toBe("a")
  })
  it("gives none when the farm is a long way off", () => {
    expect(nearestGround(at(4000, 4000), [A, B, FAR])).toBeNull()
  })
})

describe("what a machine does", () => {
  it("goes by the machine", () => {
    expect(machineWork("SelfPropelledBoomspray", 36, "Summer 2027")).toBe(
      "Spraying",
    )
    expect(machineWork("TowBehindSeeder", 12, null)).toBe("Seeding")
    expect(machineWork("Spreader", 30, null)).toBe("Spreading")
  })
  it("lets a tractor go by the operation it is in", () => {
    expect(machineWork("Tractor", 12, "Seeding")).toBe("Seeding")
    expect(machineWork("Tractor", 12, "2027")).toBe("Other work")
  })
})

describe("which jobs suit a machine", () => {
  it("matches like with like", () => {
    expect(suits("Spraying", "Spraying")).toBe(true)
    expect(suits("Spraying", "Seeding")).toBe(false)
    expect(suits("Seeding", "Spreading")).toBe(false)
  })
  it("gives a job that only lists products to a sprayer or a spreader", () => {
    expect(suits("Spraying", "Inputs")).toBe(true)
    expect(suits("Spreading", "Inputs")).toBe(true)
    expect(suits("Seeding", "Inputs")).toBe(false)
  })
  it("lets a tractor be on anything, and a ute on nothing", () => {
    expect(suits("Other work", "Seeding")).toBe(true)
    expect(suits("Other work", null)).toBe(false)
    expect(suits("Support", "Spraying")).toBe(false)
    expect(suits("Carting", "Harvest")).toBe(false)
  })

  const rows = [
    job("PLN-3", "Post-em spray", "2027-07-01T00:00:00Z", { products: 2 }),
    job("PLN-1", "Knockdown", "2027-04-13T00:00:00Z", { products: 3 }),
    job("PLN-2", "Seeding wheat", "2027-05-10T00:00:00Z", { seedings: 1 }),
    job("PLN-4", "Lime spreading", "2027-03-20T00:00:00Z", { products: 1 }),
  ]
  it("lists the sprayer's jobs, the earliest due first", () => {
    expect(jobsFor(rows, "Spraying").map((r) => r.id)).toEqual([
      "PLN-1",
      "PLN-3",
    ])
  })
  it("gives the seeder the seeding and the spreader the lime", () => {
    expect(jobsFor(rows, "Seeding").map((r) => r.id)).toEqual(["PLN-2"])
    expect(jobsFor(rows, "Spreading").map((r) => r.id)).toEqual(["PLN-4"])
  })
  it("gives a ute nothing", () => {
    expect(jobsFor(rows, "Support")).toEqual([])
  })
  it("puts a work order in place of the plan it came from", () => {
    const ordered = [
      ...rows,
      job("WOR-1", "Knockdown", "2027-04-15T00:00:00Z", {
        products: 3,
        parent: "PLN-1",
      }),
    ]
    expect(jobsFor(ordered, "Spraying").map((r) => r.id)).toEqual([
      "WOR-1",
      "PLN-3",
    ])
  })
})

describe("the mix", () => {
  it("lists what goes on with its rate, in Agworld's order", () => {
    const knock = full(job("PLN-1", "Knockdown", "2027-04-13T00:00:00Z"), 100, [
      line("Wetter", 0.2, 20, "L", { sortOrder: 2 }),
      line("Herbicide 540", 1.2, 120, "L", { sortOrder: 1 }),
      { ...line("Spraying", 1, 100, "ha"), kind: "operation" },
    ])
    expect(mixOf(knock)).toEqual([
      { name: "Herbicide 540", kind: "product", rate: "1.2 L/ha" },
      { name: "Wetter", kind: "product", rate: "0.2 L/ha" },
    ])
  })
})

describe("the same job on the next paddock", () => {
  const input: TrailInput = {
    jobId: "PLN-1",
    jobName: "Knockdown",
    work: "Spraying",
    mix: [],
    groundId: "a",
    paddock: "Paddock a",
    trailId: null,
    at: 0,
  }
  it("is the one with the same name", () => {
    const rows = [
      job("PLN-8", "Post-em spray", "2027-03-01T00:00:00Z", { products: 1 }),
      job("PLN-9", " knockdown ", "2027-04-14T00:00:00Z", { products: 3 }),
    ]
    expect(sameJobOn(rows, input)?.id).toBe("PLN-9")
  })
  it("is nothing when that paddock has no such job", () => {
    const rows = [
      job("PLN-8", "Post-em spray", "2027-03-01T00:00:00Z", { products: 1 }),
    ]
    expect(sameJobOn(rows, input)).toBeNull()
  })
})

describe("the ground a trail has covered", () => {
  /** Up and back along a paddock, a point every 50 m, a second apart. */
  const run = (x: number, y0: number, y1: number, t0: number) => {
    const points: Array<{ at: LngLat; t: number }> = []
    const n = Math.round(Math.abs(y1 - y0) / 50)
    for (let i = 0; i <= n; i++)
      points.push({
        at: at(x, y0 + ((y1 - y0) * i) / n),
        t: t0 + i * 1000,
      })
    return points
  }

  it("counts width by distance in the paddock it is in", () => {
    // 1,000 m at 36 m wide is 3.6 ha.
    const covered = coveredGround(run(500, 0, 1000, 0), 36, [A, B])
    expect(covered.get("a")).toBeCloseTo(3.6, 1)
    expect(covered.has("b")).toBe(false)
  })
  it("splits a trail across the paddocks it crossed", () => {
    const points = [...run(500, 0, 1000, 0), ...run(1400, 0, 500, 60_000)]
    const covered = coveredGround(points, 36, [A, B])
    expect(covered.get("a")).toBeCloseTo(3.6, 1)
    expect(covered.get("b")).toBeCloseTo(1.8, 1)
  })
  it("does not count the jump between two runs", () => {
    // The 800 m from the end of one run to the start of the next is no pass.
    const points = [...run(100, 0, 1000, 0), ...run(900, 1000, 0, 30_000)]
    const covered = coveredGround(points, 36, [A])
    expect(covered.get("a")).toBeCloseTo(7.2, 1)
  })
  it("never counts more than the paddock holds", () => {
    const points: Array<{ at: LngLat; t: number }> = []
    for (let pass = 0; pass < 30; pass++)
      points.push(
        ...(pass % 2
          ? run(1450, 500, 0, pass * 20_000)
          : run(1450, 0, 500, pass * 20_000)),
      )
    expect(coveredGround(points, 36, [B]).get("b")).toBe(25)
  })
  it("leaves out a paddock the trail only clipped", () => {
    const covered = coveredGround(run(500, 950, 1000, 0), 12, [A])
    expect(covered.size).toBe(0)
  })
  it("counts nothing outside every paddock", () => {
    expect(coveredGround(run(1100, 0, 1000, 0), 36, [A, B]).size).toBe(0)
  })
})

describe("plan to actual", () => {
  const knock = full(job("PLN-1", "Knockdown", "2027-04-13T00:00:00Z"), 100, [
    line("Herbicide 540", 1.2, 120),
    line("Wetter", 0.2, 20),
  ])

  it("scales each product to the ground covered", () => {
    const row = toActual(A, 62, knock)
    expect(row).toMatchObject({
      groundId: "a",
      paddock: "Paddock a",
      doneHa: 62,
      plannedHa: 100,
      jobId: "PLN-1",
      jobName: "Knockdown",
      complete: false,
    })
    expect(row.share).toBeCloseTo(0.62)
    expect(row.lines).toEqual([
      { name: "Herbicide 540", planned: "120 L", actual: "74.4 L" },
      { name: "Wetter", planned: "20 L", actual: "12.4 L" },
    ])
  })
  it("calls it complete at 95% of the plan, as Agworld does", () => {
    expect(toActual(A, 94, knock).complete).toBe(false)
    expect(toActual(A, 95, knock).complete).toBe(true)
    expect(toActual(A, 100, knock).share).toBe(1)
  })
  it("takes one paddock's part of a job on several", () => {
    const two: JobFull = {
      ...knock,
      area: { scalar: 125, units: "ha" },
      fields: [
        { ...knock.fields[0], area: 100, boundaryId: "FBD-A" },
        { ...knock.fields[0], id: "AFL-2", area: 25, boundaryId: "FBD-B" },
      ],
      lines: [line("Herbicide 540", 1.2, 150)],
    }
    const row = toActual(B, 25, two, "FBD-B")
    expect(row.plannedHa).toBe(25)
    expect(row.lines).toEqual([
      { name: "Herbicide 540", planned: "30 L", actual: "30 L" },
    ])
    expect(row.complete).toBe(true)
  })
  it("is ground on its own where the paddock has no plan", () => {
    expect(toActual(B, 12, null)).toMatchObject({
      paddock: "Paddock b",
      doneHa: 12,
      plannedHa: null,
      share: null,
      jobId: null,
      lines: [],
      complete: false,
    })
  })
})

describe("what has been put against a job", () => {
  const put = (
    jobId: string,
    doneHa: number,
    complete = false,
  ): TrailActual => ({
    trailId: "t",
    at: 0,
    jobId,
    jobName: "Knockdown",
    groundId: "a",
    paddock: "Paddock a",
    doneHa,
    plannedHa: 100,
    complete,
    by: "Sam",
  })
  it("adds up the trails on one job", () => {
    const all = [put("PLN-1", 40), put("PLN-1", 22), put("PLN-2", 9, true)]
    expect(doneFor(all, "PLN-1")).toEqual({
      ha: 62,
      complete: false,
      trails: 2,
    })
    expect(doneFor(all, "PLN-2")).toEqual({ ha: 9, complete: true, trails: 1 })
    expect(doneFor(all, "PLN-3")).toEqual({ ha: 0, complete: false, trails: 0 })
  })
  it("says so in a few words", () => {
    expect(haOf(62, 120)).toBe("62 of 120 ha")
    expect(haOf(7.25, null)).toBe("7.3 ha")
  })
})
