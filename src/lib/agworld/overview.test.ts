import { describe, expect, it } from "vitest"
import {
  cardFacts,
  inputsLine,
  leadFirst,
  machineTime,
  shortList,
  sketchJob,
} from "./overview"
import type { PassPoint } from "./passes"
import type { WorkReport } from "./workReport"

// A field twice as wide as it is tall, about 2 km by 1 km near 31° south.
const W = 117
const S = -31
const KY = 111_320
const KX = KY * Math.cos((-30.9955 * Math.PI) / 180)
const at = (x: number, y: number): [number, number] => [W + x / KX, S + y / KY]
const FIELD = {
  type: "Polygon",
  coordinates: [[at(0, 0), at(2000, 0), at(2000, 1000), at(0, 1000), at(0, 0)]],
}
const pt = (x: number, y: number, leg = 0, inField = true): PassPoint => ({
  at: at(x, y),
  t: 0,
  leg,
  inField,
})
/** Every "x,y" pair in a path. */
const pairs = (d: string) =>
  [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [+m[1], +m[2]])

describe("a job's drawing", () => {
  it("fits the field into the square and keeps its shape", () => {
    const s = sketchJob(FIELD, [], 200, 10)
    expect(s).not.toBeNull()
    const xs = pairs(s!.field).map((p) => p[0])
    const ys = pairs(s!.field).map((p) => p[1])
    // The long side takes the room; the short side sits in the middle.
    expect(Math.min(...xs)).toBeCloseTo(10, 0)
    expect(Math.max(...xs)).toBeCloseTo(190, 0)
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(90, 0)
    expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(100, 0)
  })

  it("draws a trail as wide as the implement", () => {
    const s = sketchJob(
      FIELD,
      [{ width: 36, points: [pt(0, 500), pt(2000, 500)] }],
      200,
      10,
    )
    // 2 km across 180 units: 36 m is a little over 3 units.
    expect(s!.trails).toHaveLength(1)
    expect(s!.trails[0].width).toBeCloseTo((36 / 2000) * 180, 1)
    expect(s!.trails[0].d.startsWith("M10.0,100.0L190.0,100.0")).toBe(true)
  })

  it("lifts the pen between visits and outside the field", () => {
    const s = sketchJob(FIELD, [
      {
        width: 12,
        points: [
          pt(0, 100),
          pt(1000, 100),
          pt(2400, 100, 0, false),
          pt(1000, 300),
          pt(0, 300),
          pt(0, 600, 1),
          pt(1000, 600, 1),
        ],
      },
    ])
    expect(s!.trails[0].d.match(/M/g)).toHaveLength(3)
    // Nothing is drawn out to the point beyond the fence.
    expect(pairs(s!.trails[0].d).every((p) => p[0] <= 192.1)).toBe(true)
  })

  it("thins a long trail and leaves out one with nothing in the field", () => {
    const long = Array.from({ length: 6000 }, (_, i) => pt(i / 3, 500))
    const s = sketchJob(FIELD, [
      { width: 12, points: long },
      { width: 12, points: [pt(-50, 0, 0, false), pt(-60, 0, 0, false)] },
    ])
    expect(s!.trails).toHaveLength(1)
    expect(pairs(s!.trails[0].d).length).toBeLessThanOrEqual(501)
    expect(pairs(s!.trails[0].d).length).toBeGreaterThan(400)
  })

  it("is nothing without a boundary", () => {
    expect(sketchJob(null, [])).toBeNull()
  })
})

const report = (over: Partial<WorkReport> = {}): WorkReport =>
  ({
    id: "j1",
    work: "Spraying",
    guessed: false,
    start: 0,
    end: 0,
    operations: [],
    stages: [],
    crew: [
      { name: "Sam Example", areaHa: 60 },
      { name: "Alex Sample", areaHa: 62.4 },
    ],
    path: { seconds: 22_320, kmh: 17.6 },
    ground: null,
    hours: [],
    weather: null,
    weatherSource: "",
    ...over,
  }) as unknown as WorkReport

describe("a job's card", () => {
  it("says what the trails cover until the ground is worked out", () => {
    const f = cardFacts(report())
    expect(f.ground).toBe("122 ha")
    expect(f.share).toBeNull()
    expect(f.time).toBe("6.2 h")
    expect(f.speed).toBe("18 km/h")
    expect(f.people).toBe("Sam, Alex")
    expect(f.weather).toBeNull()
  })

  it("gives the ground covered as a share of the field's own area", () => {
    const f = cardFacts(
      report({
        ground: { coveredHa: 118.6, ofStated: 0.97, ofField: 0.9 } as any,
      }),
    )
    expect(f.ground).toBe("119 ha")
    expect(f.share).toBe("97%")
  })

  it("falls back to the boundary, and never says more than all of it", () => {
    const f = cardFacts(
      report({
        ground: { coveredHa: 101, ofStated: null, ofField: 1.01 } as any,
      }),
    )
    expect(f.share).toBe("100%")
  })

  it("sums the weather up in one line", () => {
    const w = {
      code: 2,
      tempMin: 11.6,
      tempMax: 18.2,
      windAvg: 13.7,
      windFrom: "SE",
      rain: 0,
    }
    expect(cardFacts(report({ weather: w as any })).weather).toEqual({
      code: 2,
      text: "12–18° · SE 14 km/h",
    })
    expect(
      cardFacts(report({ weather: { ...w, tempMax: 11.9, rain: 1.24 } as any }))
        .weather?.text,
    ).toBe("12° · SE 14 km/h · 1.2 mm")
  })

  it("keeps names and times short", () => {
    expect(shortList(["Sam", "Alex", "Sam", "Jo"])).toBe("Sam +2")
    expect(shortList(["Sam"])).toBe("Sam")
    expect(machineTime(40)).toBe("1 min")
    expect(machineTime(2700)).toBe("45 min")
    expect(
      cardFacts(report({ path: { seconds: 0, kmh: null } as any })).speed,
    ).toBeNull()
  })

  it("names the first input and counts the rest", () => {
    expect(inputsLine(null).text).toBe("Reading…")
    expect(inputsLine([]).text).toBe("None listed")
    expect(inputsLine(["Grass spray"])).toEqual({
      text: "Grass spray",
      title: "Grass spray",
    })
    expect(inputsLine(["Grass spray", "Wetter", "Oil"])).toEqual({
      text: "Grass spray +2",
      title: "Grass spray, Wetter, Oil",
    })
  })
})

describe("which input a card names", () => {
  it("puts the seed first, then the dearest, and leaves ties as they were", () => {
    const rows = [
      { name: "Wetter", kind: "product" as const, cost: 1 },
      { name: "Unpriced A", kind: "product" as const, cost: null },
      { name: "Grass spray", kind: "product" as const, cost: 480 },
      { name: "Unpriced B", kind: "product" as const, cost: null },
      { name: "Wheat seed", kind: "seeding" as const, cost: null },
    ]
    expect(leadFirst(rows).map((r) => r.name)).toEqual([
      "Wheat seed",
      "Grass spray",
      "Wetter",
      "Unpriced A",
      "Unpriced B",
    ])
    expect(rows[0].name).toBe("Wetter")
  })
})
