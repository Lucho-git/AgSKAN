import { describe, expect, it } from "vitest"
import {
  drawnPasses,
  filterPasses,
  metres,
  ruleCounts,
  tagFor,
  toJobs,
  toPass,
  toPasses,
  workOf,
  type RawPoint,
  type RawTrail,
  type RuleId,
} from "./passes"
import {
  activeLegs,
  buildClock,
  clockTime,
  IDLE_CUT_MS,
  locate,
  realTime,
} from "./replay"

// A square field about 1 km across (roughly 100 ha), near 31° south.
const W = 117
const S = -31
const DX = 0.0105 // ~1 km of longitude at this latitude
const DY = 0.009 // ~1 km of latitude
const FIELD = {
  type: "Polygon",
  coordinates: [
    [
      [W, S],
      [W + DX, S],
      [W + DX, S + DY],
      [W, S + DY],
      [W, S],
    ],
  ],
}
const HA = 100
const DAY = 86_400_000
const T0 = Date.UTC(2026, 4, 10, 0, 0, 0)

/**
 * Up-and-back runs across the field, a point every `step` seconds, at about
 * `speed` metres a second. `x0`/`x1` are fractions of the field's width, so
 * values outside 0..1 are over the fence.
 */
function runs(opts: {
  start: number
  rows: number
  x0?: number
  x1?: number
  y?: number
  speed?: number
  step?: number
}): RawPoint[] {
  const {
    start,
    rows,
    x0 = 0.02,
    x1 = 0.98,
    y = 0.1,
    speed = 3,
    step = 10,
  } = opts
  const pts: RawPoint[] = []
  let t = start
  const perStep = (speed * step) / 1000 / (x1 - x0) // fraction of a row per step
  for (let r = 0; r < rows; r++) {
    const lat = S + DY * (y + r * 0.02)
    for (let f = 0; f <= 1.0001; f += perStep) {
      const along = r % 2 ? 1 - f : f
      const fx = x0 + (x1 - x0) * along
      pts.push([W + DX * fx, lat, t, 1, 0])
      t += step * 1000
    }
  }
  return pts
}

function trail(over: Partial<RawTrail> & { pts: RawPoint[] }): RawTrail {
  return {
    id: "t1",
    vehicle_id: "v1",
    operation_id: "op1",
    operation: "Seeding",
    year: 2026,
    start: new Date(over.pts[0][2]).toISOString(),
    end: new Date(over.pts[over.pts.length - 1][2]).toISOString(),
    color: "Red",
    width: 18,
    operator: "Sam Example",
    operator_recorded: true,
    machine: null,
    machine_now: null,
    ...over,
  }
}

const ALL_RULES = new Set<RuleId>(["support", "brief", "fence", "through"])

describe("what a trail was doing", () => {
  it("believes the machine saved on the trail", () => {
    const w = workOf("HeaderDuals", 12, "November")
    expect(w).toMatchObject({
      work: "Harvest",
      art: "HeaderDuals",
      guessed: false,
    })
    expect(workOf("FourWheelDriveChaserBin", 4, "November").work).toBe(
      "Carting",
    )
    expect(workOf("FarmUte", 4, "Harvest").work).toBe("Support")
  })

  it("lets the operation say what a tractor was pulling", () => {
    const w = workOf("Tractor", 12, "Rolling 2026")
    expect(w).toMatchObject({ work: "Rolling", art: "Tractor", guessed: true })
    expect(workOf("Tractor", 12, "June").work).toBe("Other work")
  })

  it("guesses older trails from width and operation, and says so", () => {
    expect(workOf(null, 36, "June")).toMatchObject({
      work: "Spraying",
      guessed: true,
    })
    expect(workOf(null, 36, "Spreading Urea").work).toBe("Spreading")
    expect(workOf(null, 18, "Seeding may").work).toBe("Seeding")
    expect(workOf(null, 15, "Harvest").work).toBe("Harvest")
    expect(workOf(null, 4, "Harvest").work).toBe("Carting")
    expect(workOf(null, 4, "July").work).toBe("Support")
    expect(workOf(null, 18, "June").work).toBe("Other work")
  })
})

describe("which passes count as work in the field", () => {
  it("keeps a machine that worked the field", () => {
    const p = toPass(trail({ pts: runs({ start: T0, rows: 12 }) }), FIELD, HA)!
    expect(p.rule).toBeNull()
    expect(p.work).toBe("Seeding")
    expect(p.legs).toBe(1)
    // 12 rows of ~960 m at 18 m wide is about 20 ha.
    expect(p.areaHa).toBeGreaterThan(18)
    expect(p.areaHa).toBeLessThan(23)
    expect(p.insideShare).toBeGreaterThan(0.95)
  })

  it("drops a trail that never went inside", () => {
    const pts = runs({ start: T0, rows: 3, x0: 1.02, x1: 1.5 })
    expect(toPass(trail({ pts }), FIELD, HA)).toBeNull()
  })

  it("flags a ute, however long it stayed", () => {
    const p = toPass(
      trail({
        machine: "FarmUte",
        width: 4,
        pts: runs({ start: T0, rows: 12 }),
      }),
      FIELD,
      HA,
    )!
    expect(p.rule).toBe("support")
  })

  it("flags a quick dip into the field", () => {
    const pts = runs({ start: T0, rows: 1, x0: 0.02, x1: 0.2, speed: 4 })
    const p = toPass(trail({ pts }), FIELD, HA)!
    expect(p.secondsIn).toBeLessThan(120)
    expect(p.rule).toBe("brief")
  })

  it("flags a machine working next door along the fence", () => {
    // Every row runs from well outside the field to just inside it.
    const pts = runs({ start: T0, rows: 14, x0: -0.9, x1: 0.12 })
    const p = toPass(trail({ pts }), FIELD, HA)!
    expect(p.insideShare).toBeLessThan(0.35)
    expect(p.rule).toBe("fence")
  })

  it("flags one run across a corner", () => {
    const pts = runs({ start: T0, rows: 1, speed: 2 })
    const p = toPass(trail({ pts }), FIELD, HA)!
    expect(p.secondsIn).toBeGreaterThan(120)
    expect(p.areaHa).toBeLessThan(3)
    expect(p.rule).toBe("through")
  })

  it("starts a new leg when the machine went away and came back", () => {
    const first = runs({ start: T0, rows: 4 })
    const second = runs({ start: T0 + 3 * 3_600_000, rows: 4, y: 0.5 }).map(
      (p) => [p[0], p[1], p[2], p[3], 1] as RawPoint,
    )
    const p = toPass(trail({ pts: [...first, ...second] }), FIELD, HA)!
    expect(p.legs).toBe(2)
    // The three hours away are not time in the field.
    expect(p.secondsIn).toBeLessThan(2 * 3600)
  })

  it("counts each rule and filters by rule, operation, work and person", () => {
    const passes = toPasses(
      [
        trail({ id: "a", pts: runs({ start: T0, rows: 12 }) }),
        trail({
          id: "b",
          machine: "FarmUte",
          width: 4,
          pts: runs({ start: T0, rows: 6 }),
        }),
        trail({
          id: "c",
          operation_id: "op2",
          operation: "Spraying bugs",
          width: 36,
          operator: "Alex Example",
          pts: runs({ start: T0 + 30 * DAY, rows: 10 }),
        }),
      ],
      FIELD,
      HA,
    )
    expect(ruleCounts(passes)).toMatchObject({ support: 1, brief: 0 })
    expect(filterPasses(passes, { rules: ALL_RULES }).map((p) => p.id)).toEqual(
      ["a", "c"],
    )
    expect(filterPasses(passes, { rules: new Set() })).toHaveLength(3)
    expect(
      filterPasses(passes, { rules: ALL_RULES, operationId: "op2" }).map(
        (p) => p.id,
      ),
    ).toEqual(["c"])
    expect(
      filterPasses(passes, {
        rules: ALL_RULES,
        work: new Set(["Seeding"]),
      }).map((p) => p.id),
    ).toEqual(["a"])
    expect(
      filterPasses(passes, { rules: ALL_RULES, who: "Alex Example" }).map(
        (p) => p.id,
      ),
    ).toEqual(["c"])
  })
})

describe("joining passes into jobs", () => {
  it("joins the same work on following days and splits a later visit", () => {
    const passes = toPasses(
      [
        trail({ id: "a", pts: runs({ start: T0, rows: 12 }) }),
        trail({
          id: "b",
          operator: "Alex Example",
          pts: runs({ start: T0 + DAY, rows: 12, y: 0.4 }),
        }),
        trail({ id: "c", pts: runs({ start: T0 + 40 * DAY, rows: 12 }) }),
        trail({
          id: "d",
          operation: "Spraying bugs",
          width: 36,
          pts: runs({ start: T0 + DAY, rows: 10 }),
        }),
      ],
      FIELD,
      HA,
    )
    const jobs = toJobs(passes)
    expect(jobs.map((j) => [j.work, j.passes.length])).toEqual([
      ["Seeding", 2],
      ["Spraying", 1],
      ["Seeding", 1],
    ])
    expect(jobs[0].people).toEqual(["Sam Example", "Alex Example"])
    expect(jobs[0].areaHa).toBeCloseTo(passes[0].areaHa + passes[1].areaHa, 5)
    expect(jobs[0].arts).toEqual(["TowBehindSeeder"])
  })

  const header = (id: string, start: number) =>
    trail({
      id,
      operation: "Harvest",
      machine: "HeaderDuals",
      width: 12,
      pts: runs({ start, rows: 10 }),
    })
  const chaser = (id: string, start: number) =>
    trail({
      id,
      vehicle_id: "v2",
      operation: "Harvest",
      machine: "FourWheelDriveChaserBin",
      width: 4,
      operator: "Alex Example",
      pts: runs({ start, rows: 6, y: 0.5 }),
    })

  it("puts carting with the harvest it was done during", () => {
    const passes = toPasses(
      [header("h", T0), chaser("c", T0 + 600_000)],
      FIELD,
      HA,
    )
    expect(passes.map((p) => p.work)).toEqual(["Harvest", "Carting"])
    const jobs = toJobs(passes)
    expect(jobs.map((j) => j.work)).toEqual(["Harvest"])
    const [job] = jobs
    expect(job.passes.map((p) => p.id)).toEqual(["h"])
    expect(job.support.map((p) => p.id)).toEqual(["c"])
    expect(drawnPasses(job).map((p) => p.id)).toEqual(["h", "c"])
    // Who was there, but none of its ground, distance or time.
    expect(job.people).toEqual(["Sam Example", "Alex Example"])
    expect(job.areaHa).toBeCloseTo(passes[0].areaHa, 5)
    expect(job.metres).toBeCloseTo(passes[0].metresIn, 5)
    expect(job.seconds).toBeCloseTo(passes[0].secondsIn, 5)
    expect(job.arts).toEqual(["HeaderDuals"])
  })

  it("leaves carting a job of its own when there was no harvest", () => {
    const passes = toPasses(
      [header("h", T0), chaser("c", T0 + 20 * DAY)],
      FIELD,
      HA,
    )
    const jobs = toJobs(passes)
    expect(
      jobs.map((j) => [j.work, j.passes.length, j.support.length]),
    ).toEqual([
      ["Harvest", 1, 0],
      ["Carting", 1, 0],
    ])
  })
})

describe("name tags", () => {
  it("shortens a person to a first name and a numbered device to initials", () => {
    expect(tagFor("Sam Example")).toBe("Sam")
    expect(tagFor("Tablet 4")).toBe("T4")
    expect(tagFor("Header iPad 12")).toBe("HI12")
    expect(tagFor(null)).toBe("")
  })
})

describe("the replay clock", () => {
  const passes = toPasses(
    [
      trail({ id: "a", pts: runs({ start: T0, rows: 6 }) }),
      // Overlaps the first machine for a while.
      trail({
        id: "b",
        operator: "Alex Example",
        pts: runs({ start: T0 + 600_000, rows: 6, y: 0.5 }),
      }),
      // A month later.
      trail({ id: "c", pts: runs({ start: T0 + 30 * DAY, rows: 6 }) }),
    ],
    FIELD,
    HA,
  )
  const clock = buildClock(passes)!

  it("cuts the month nobody was there down to a few seconds", () => {
    const worked = passes.reduce(
      (n, p) => n + (p.points[p.points.length - 1].t - p.points[0].t),
      0,
    )
    expect(clock.total).toBeLessThan(worked + 3 * IDLE_CUT_MS)
    expect(clock.total).toBeGreaterThan(worked / 2)
    expect(clock.breaks).toHaveLength(2)
    expect(clock.legs).toHaveLength(3)
  })

  it("keeps real time and clock time in step", () => {
    const late = passes[2].points[10].t
    const at = clockTime(clock, late)
    expect(realTime(clock, at)).toBe(late)
    expect(realTime(clock, 0)).toBe(passes[0].points[0].t)
    expect(clockTime(clock, T0 - DAY)).toBe(0)
    // A moment in the idle month lands in the short gap before the last visit.
    const gap = clockTime(clock, T0 + 10 * DAY)
    expect(gap).toBeLessThan(clockTime(clock, late))
    expect(gap).toBeGreaterThan(clockTime(clock, passes[1].points[5].t))
  })

  it("has both machines out while their trails overlap", () => {
    const both = clockTime(clock, T0 + 900_000)
    expect(
      activeLegs(clock, both)
        .map((l) => l.pass.id)
        .sort(),
    ).toEqual(["a", "b"])
    const last = clockTime(clock, passes[2].points[10].t)
    expect(activeLegs(clock, last).map((l) => l.pass.id)).toEqual(["c"])
  })

  it("places a machine between its points, heading along its run, at its real speed", () => {
    const leg = clock.legs.find((l) => l.pass.id === "a")!
    const a = leg.points[4]
    const b = leg.points[5]
    const spot = locate(leg, (a.axis + b.axis) / 2)
    expect(spot.index).toBe(4)
    expect(metres(a.at, spot.at)).toBeCloseTo(metres(a.at, b.at) / 2, 0)
    // The first row runs west to east at 3 m/s.
    expect(spot.heading).toBeGreaterThan(85)
    expect(spot.heading).toBeLessThan(95)
    expect(spot.speed).toBeGreaterThan(10)
    expect(spot.speed).toBeLessThan(11.6)
  })

  it("does not let a machine parked in the field hold the clock up", () => {
    const pts = runs({ start: T0, rows: 4 })
    const last = pts[pts.length - 1]
    // An hour stopped at the end of the row, then two more rows.
    const after = runs({ start: last[2] + 3_600_000, rows: 2, y: 0.18 })
    const one = toPasses([trail({ pts: [...pts, ...after] })], FIELD, HA)
    const c = buildClock(one)!
    const moving =
      pts[pts.length - 1][2] -
      pts[0][2] +
      (after[after.length - 1][2] - after[0][2])
    expect(c.total).toBeLessThan(moving + 3 * IDLE_CUT_MS)
  })

  it("returns nothing when there is nothing to play", () => {
    expect(buildClock([])).toBeNull()
  })
})
