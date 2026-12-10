import { describe, expect, it } from "vitest"
import { makeGrid, stageGround, stagesOf, stamp, survey } from "./ground"
import { toJobs, toPass, type Pass, type RawPoint } from "./passes"
import {
  compass,
  deltaT,
  deltaTBand,
  hourAt,
  loadHourly,
  parseHourly,
  pickHours,
  summarise,
  wetBulb,
  workedHours,
} from "./weather"
import { buildReport, inputAmount, inputRows } from "./workReport"

// A square field 1 km across near 31° south: 100 ha.
const W = 117
const S = -31
const KX = 111_320 * Math.cos((-30.9955 * Math.PI) / 180)
const KY = 111_320
const SIDE = 1000
const at = (x: number, y: number): [number, number] => [W + x / KX, S + y / KY]
const ring = (x0: number, y0: number, x1: number, y1: number) => [
  at(x0, y0),
  at(x1, y0),
  at(x1, y1),
  at(x0, y1),
  at(x0, y0),
]
const FIELD = { type: "Polygon", coordinates: [ring(0, 0, SIDE, SIDE)] }
const T0 = Date.UTC(2026, 4, 10, 0, 0, 0)

/**
 * Runs east and west across the field, `gap` metres apart, starting `y0`
 * metres up, at 5 metres a second with a fix every 4 seconds.
 */
function swaths(opts: {
  rows: number
  gap: number
  y0: number
  start?: number
  x0?: number
  x1?: number
}): RawPoint[] {
  const { rows, gap, y0, start = T0, x0 = 0, x1 = SIDE } = opts
  const pts: RawPoint[] = []
  let t = start
  for (let r = 0; r < rows; r++) {
    for (let d = 0; d <= x1 - x0; d += 20) {
      const x = r % 2 ? x1 - d : x0 + d
      pts.push([...at(x, y0 + r * gap), t, 1, 0])
      t += 4000
    }
    t += 30_000 // the turn at the end
  }
  return pts
}

function pass(
  id: string,
  width: number,
  pts: RawPoint[],
  operation = "Seeding",
  boundary: any = FIELD,
): Pass {
  const p = toPass(
    {
      id,
      vehicle_id: "v-" + id,
      operation_id: "op",
      operation,
      year: 2026,
      start: new Date(pts[0][2]).toISOString(),
      end: new Date(pts[pts.length - 1][2]).toISOString(),
      color: "Red",
      width,
      operator: "Sam Example",
      operator_recorded: true,
      machine: null,
      machine_now: null,
      pts,
    },
    boundary,
    100,
  )
  if (!p) throw new Error("no pass")
  return p
}

describe("the ground a job went over", () => {
  it("lays a grid over the field and knows its area", () => {
    const grid = makeGrid(FIELD)!
    const ha = (grid.cellsIn * grid.cell * grid.cell) / 10_000
    expect(ha).toBeGreaterThan(98)
    expect(ha).toBeLessThan(102)
  })

  it("leaves holes in the boundary out", () => {
    const holed = {
      type: "Polygon",
      coordinates: [ring(0, 0, SIDE, SIDE), ring(400, 400, 600, 600)],
    }
    const grid = makeGrid(holed)!
    const ha = (grid.cellsIn * grid.cell * grid.cell) / 10_000
    expect(ha).toBeGreaterThan(94)
    expect(ha).toBeLessThan(98)
  })

  it("counts side-by-side runs once", () => {
    // 20 m machine, 20 m apart, ten runs: 20 ha with next to no overlap.
    const p = pass("a", 20, swaths({ rows: 10, gap: 20, y0: 110 }))
    const s = survey(FIELD, toJobs([p]))!
    const g = [...s.byJob.values()][0]
    expect(g.coveredHa).toBeGreaterThan(19)
    expect(g.coveredHa).toBeLessThan(21)
    expect(g.overlapHa / g.coveredHa).toBeLessThan(0.05)
    expect(g.missedHa).toBeGreaterThan(75)
  })

  it("sees runs that are too close together as overlap", () => {
    // 20 m machine but only 10 m apart: half of every run is done twice.
    const p = pass("a", 20, swaths({ rows: 10, gap: 10, y0: 110 }))
    const s = survey(FIELD, toJobs([p]))!
    const g = [...s.byJob.values()][0]
    expect(g.coveredHa).toBeGreaterThan(10)
    expect(g.coveredHa).toBeLessThan(12)
    expect(g.overlapHa / g.coveredHa).toBeGreaterThan(0.7)
    expect(g.appliedHa).toBeGreaterThan(19)
  })

  it("does not call a parked machine overlap", () => {
    const pts = swaths({ rows: 2, gap: 20, y0: 110 })
    const last = pts[pts.length - 1]
    // Ten minutes of GPS wobble on the spot.
    for (let i = 1; i <= 60; i++)
      pts.push([last[0] + (i % 2) * 1e-6, last[1], last[2] + i * 10_000, 1, 0])
    const p = pass("a", 20, pts)
    const grid = makeGrid(FIELD)!
    const count = stamp(grid, [p])
    let twice = 0
    for (const n of count) if (n > 1) twice++
    expect((twice * grid.cell * grid.cell) / 10_000).toBeLessThan(0.3)
  })

  it("works out the ground no job has ever been on", () => {
    // Two jobs both leave the top 30% of the field alone.
    const seed = pass(
      "seed",
      20,
      swaths({ rows: 35, gap: 20, y0: 10 }),
      "Seeding",
    )
    const spray = pass(
      "spray",
      36,
      swaths({ rows: 19, gap: 36, y0: 18, start: T0 + 30 * 86_400_000 }),
      "Spraying",
    )
    const jobs = toJobs([seed, spray])
    expect(jobs).toHaveLength(2)
    const s = survey(FIELD, jobs)!
    expect(s.basis).toBe(2)
    expect(s.workedHa).toBeGreaterThan(66)
    expect(s.workedHa).toBeLessThan(73)
    expect(s.neverHa).toBeGreaterThan(27)

    const report = buildReport(jobs[0], s, null, 72)
    expect(report.ground!.ofStated).toBeGreaterThan(0.95)
    expect(report.ground!.ofField).toBeLessThan(0.73)
    expect(report.ground!.ofWorked).toBeGreaterThan(0.95)
    expect(report.crew).toHaveLength(1)
    expect(report.crew[0].name).toBe("Sam Example")
    expect(report.path.kmh).toBeGreaterThan(15)
    expect(report.path.kmh).toBeLessThan(20)
    expect(report.path.trails).toBe(1)
  })

  it("gives one row to a machine and driver, however many trails", () => {
    const morning = pass("a", 20, swaths({ rows: 4, gap: 20, y0: 110 }))
    const later = pass(
      "b",
      20,
      swaths({ rows: 4, gap: 20, y0: 190, start: T0 + 3 * 3_600_000 }),
    )
    // The same machine, so the same row.
    later.vehicleId = morning.vehicleId
    const other = pass(
      "c",
      20,
      swaths({ rows: 4, gap: 20, y0: 400, start: T0 + 600_000 }),
    )
    const jobs = toJobs([morning, later, other])
    expect(jobs).toHaveLength(1)
    const report = buildReport(jobs[0], null, null)
    expect(report.crew).toHaveLength(2)
    expect(report.crew[0]).toMatchObject({ trails: 2, visits: 2 })
    expect(report.crew[0].metres).toBeCloseTo(morning.metresIn + later.metresIn)
    expect(report.path.trails).toBe(3)
  })

  it("holds back the never-worked ground when one job is all there is", () => {
    const p = pass("a", 20, swaths({ rows: 10, gap: 20, y0: 110 }))
    const jobs = toJobs([p])
    const report = buildReport(jobs[0], survey(FIELD, jobs), null)
    expect(report.ground!.workedHa).toBeNull()
    expect(report.ground!.ofWorked).toBeNull()
  })
})

describe("a job done in stages", () => {
  const DAY = 86_400_000
  // 20 m boom, 20 m apart: fifteen runs is a 300 m band, about 30 ha.
  const band = (id: string, y0: number, day: number, rows = 15) =>
    pass(
      id,
      20,
      swaths({ rows, gap: 20, y0, start: T0 + day * DAY }),
      "Spraying",
    )
  const staged = (passes: Pass[]) =>
    toJobs(passes, 36, stagesOf(FIELD, toJobs(passes)))

  it("joins days that each go onto new ground", () => {
    const passes = [band("a", 10, 0), band("b", 330, 2), band("c", 650, 6)]
    expect(toJobs(passes)).toHaveLength(3)
    const jobs = staged(passes)
    expect(jobs).toHaveLength(1)
    expect(jobs[0].parts).toHaveLength(3)
    expect(jobs[0].passes).toHaveLength(3)
    expect(jobs[0].id).toBe(toJobs(passes)[0].id)
    expect(jobs[0].end).toBe(passes[2].end)

    const s = survey(FIELD, jobs)!
    const whole = s.byJob.get(jobs[0].id)!
    expect(whole.coveredHa).toBeGreaterThan(85)
    const shares = stageGround(s, jobs[0].id)
    expect(shares).toHaveLength(3)
    for (const part of shares) {
      expect(part.freshHa).toBeGreaterThan(27)
      expect(part.againHa).toBeLessThan(2)
    }

    const report = buildReport(jobs[0], s, null)
    expect(report.stages).toHaveLength(3)
    expect(report.stages[1].freshHa).toBeGreaterThan(27)
    expect(report.stages.map((x) => x.trails)).toEqual([1, 1, 1])
  })

  it("keeps a second coat over the same ground as its own job", () => {
    const passes = [band("a", 10, 0), band("b", 330, 2), band("again", 10, 5)]
    const jobs = staged(passes)
    expect(jobs.map((j) => j.parts.length)).toEqual([2, 1])
    expect(jobs[1].passes[0].id).toBe("again")
  })

  it("keeps a whole-paddock coat apart from a small job it goes back over", () => {
    // One corner first, then the whole paddock six days later: mostly new
    // ground, but it covers all of the first job again.
    const passes = [band("corner", 10, 0, 9), band("whole", 10, 6, 45)]
    const jobs = staged(passes)
    expect(jobs).toHaveLength(2)
    expect(jobs.map((j) => j.passes[0].id)).toEqual(["corner", "whole"])
    // The same two days apart, with a smaller corner.
    expect(
      staged([band("corner", 10, 0, 3), band("whole", 10, 2, 45)]),
    ).toHaveLength(2)
  })

  it("still joins a day that laps a little onto the day before", () => {
    // The second day starts two runs back inside the first day's ground.
    const jobs = staged([band("a", 10, 0), band("b", 290, 2)])
    expect(jobs).toHaveLength(1)
    expect(jobs[0].parts).toHaveLength(2)
  })

  it("leaves work more than ten days apart alone", () => {
    const jobs = staged([band("a", 10, 0), band("b", 330, 12)])
    expect(jobs).toHaveLength(2)
  })

  it("takes a small bit soon after as the job being finished off", () => {
    // Three runs back over ground already done, the next day.
    const jobs = staged([band("a", 10, 0), band("touch", 10, 2, 3)])
    expect(jobs).toHaveLength(1)
    // The same bit a week later is something else.
    expect(staged([band("a", 10, 0), band("touch", 10, 7, 3)])).toHaveLength(2)
  })

  it("only joins work of the same kind", () => {
    const seed = pass("s", 20, swaths({ rows: 15, gap: 20, y0: 330 }))
    const jobs = staged([band("a", 10, 1), seed])
    expect(jobs).toHaveLength(2)
  })

  it("says nothing of stages for a job done in one go", () => {
    const jobs = staged([band("a", 10, 0)])
    const s = survey(FIELD, jobs)!
    expect(stageGround(s, jobs[0].id)).toEqual([])
    expect(buildReport(jobs[0], s, null).stages).toEqual([])
  })
})

describe("Agworld's inputs across a job's records", () => {
  const line = (
    name: string,
    rate: number,
    total: number,
    cost: number | null,
    kind: "product" | "seeding" | "operation" = "product",
  ) =>
    ({
      id: name + total,
      kind,
      name,
      rate: { scalar: rate, units: "L/ha" },
      mixMethod: "per_area",
      total: { scalar: total, units: "L" },
      unitCost: { scalar: 12, units: "dollar/L" },
      totalCost: cost === null ? null : { scalar: cost, units: "dollar" },
      sortOrder: 0,
      refId: "PRD-" + name,
      refType: "products",
      raw: null,
    }) as const

  const ha = (n: number) => ({ scalar: n, units: "ha" })

  it("adds the same product at the same rate up", () => {
    const rows = inputRows([
      {
        area: ha(74),
        lines: [line("Mix A", 0.5, 37, 444), line("Wetter", 0.2, 14.8, null)],
      },
      { area: ha(126), lines: [line("Mix A", 0.5, 63, 756)] },
    ])
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      name: "Mix A",
      records: 2,
      cost: 1200,
      total: { scalar: 100, units: "L" },
    })
    expect(rows[1]).toMatchObject({ name: "Wetter", records: 1, cost: null })
  })

  it("takes rates a rounding apart as one, averaged by area", () => {
    // Agworld works each actual's rate back from its total, so they wobble.
    const rows = inputRows([
      { area: ha(120), lines: [line("Mix A", 0.33, 39.6, 400)] },
      { area: ha(40), lines: [line("Mix A", 0.34, 13.6, 140)] },
    ])
    expect(rows).toHaveLength(1)
    expect((rows[0].rate as any).scalar).toBeCloseTo(0.3325)
    expect(rows[0].cost).toBe(540)
  })

  it("keeps a different rate apart, and leaves operations out", () => {
    const rows = inputRows([
      { area: ha(74), lines: [line("Mix A", 0.5, 37, 444)] },
      {
        area: ha(79),
        lines: [
          line("Mix A", 0.8, 63, 756),
          line("Spraying", 1, 1, 10, "operation"),
        ],
      },
    ])
    expect(rows.map((r) => r.records)).toEqual([1, 1])
  })
})

describe("what a rate comes to on the ground", () => {
  it("multiplies a per-hectare rate out and picks a readable unit", () => {
    expect(inputAmount({ scalar: 30, units: "g/ha" }, 178.7)).toBe("5.36 kg")
    expect(inputAmount({ scalar: 80, units: "kg/ha" }, 180)).toBe("14.4 t")
    expect(inputAmount({ scalar: 0.5, units: "L/ha" }, 198)).toBe("99 L")
    expect(inputAmount({ scalar: 250, units: "mL/ha" }, 10)).toBe("2.5 L")
    // Litres stay litres, as Agworld shows them.
    expect(inputAmount({ scalar: 75, units: "L/ha" }, 180)).toBe("13,500 L")
  })
  it("leaves mix rates and missing areas alone", () => {
    expect(inputAmount({ scalar: 1, units: "L/100L" }, 198)).toBeNull()
    expect(inputAmount({ scalar: 30, units: "g/ha" }, null)).toBeNull()
    expect(inputAmount(null, 198)).toBeNull()
  })
})

describe("the weather at the time", () => {
  const hourly = {
    time: [0, 1, 2, 3].map((h) => T0 / 1000 + h * 3600),
    temperature_2m: [12, 14, 20, null],
    relative_humidity_2m: [90, 80, 50, null],
    precipitation: [0, 0.4, 0, null],
    weather_code: [1, 61, 2, null],
    wind_speed_10m: [8, 12, 20, null],
    wind_direction_10m: [225, 230, 270, null],
    wind_gusts_10m: [15, 22, 35, null],
  }

  it("works Delta T out from the wet bulb", () => {
    expect(wetBulb(20, 50)).toBeGreaterThan(13.4)
    expect(wetBulb(20, 50)).toBeLessThan(14)
    expect(deltaT(20, 50)).toBeGreaterThan(6)
    expect(deltaT(20, 50)).toBeLessThan(6.6)
    expect(deltaT(null, 50)).toBeNull()
    expect(deltaTBand(5)).toBe("good")
    expect(deltaTBand(9)).toBe("edge")
    expect(deltaTBand(1)).toBe("out")
    expect(deltaTBand(12)).toBe("out")
  })

  it("reads hours and drops the empty ones", () => {
    const hours = parseHourly(hourly)
    expect(hours).toHaveLength(3)
    expect(hours[1]).toMatchObject({ t: T0 + 3_600_000, code: 61, rain: 0.4 })
    expect(hourAt(hours, T0 + 3_600_000 + 59 * 60_000)?.temp).toBe(14)
    expect(hourAt(hours, T0 + 5 * 3_600_000)).toBeNull()
    expect(compass(225)).toBe("SW")
    expect(compass(-10)).toBe("N")
  })

  it("keeps the hours worked and sums them up", () => {
    // Two runs take about seven minutes: all inside the first hour.
    const p = pass("a", 20, swaths({ rows: 2, gap: 20, y0: 110 }))
    expect(workedHours([p])).toEqual([T0])
    const all = parseHourly(hourly)
    expect(pickHours(all, [T0, T0 + 3_600_000])).toHaveLength(2)
    const sum = summarise(all)!
    expect(sum.code).toBe(61)
    expect(sum.tempMin).toBe(12)
    expect(sum.tempMax).toBe(20)
    expect(sum.gustMax).toBe(35)
    expect(sum.rain).toBeCloseTo(0.4)
    expect(sum.windFrom).toBe("SW")
    expect(summarise([])).toBeNull()
  })

  it("asks in UTC, to about a kilometre, and falls back", async () => {
    const asked: string[] = []
    const fake = (async (url: string) => {
      asked.push(url)
      const empty = asked.length === 1
      return {
        ok: true,
        json: async () => ({
          hourly: empty ? { time: [] } : hourly,
        }),
      }
    }) as unknown as typeof fetch
    const res = await loadHourly(
      [117.123456, -31.987654],
      T0,
      T0 + 7_200_000,
      fake,
    )
    expect(asked).toHaveLength(2)
    expect(asked[0]).toContain("archive-api.open-meteo.com")
    expect(asked[0]).toContain("latitude=-31.99&longitude=117.12")
    expect(asked[0]).toContain("timezone=GMT&timeformat=unixtime")
    expect(asked[0]).toContain("start_date=2026-05-09&end_date=2026-05-10")
    expect(asked[1]).toContain("historical-forecast-api.open-meteo.com")
    expect(res.hours).toHaveLength(3)
    expect(res.error).toBeNull()
  })
})
