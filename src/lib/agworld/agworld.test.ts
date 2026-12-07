import { describe, expect, it } from "vitest"
import {
  cost,
  fmtDuration,
  isDateOnly,
  kindOfId,
  money,
  qty,
  scalar,
} from "./format"
import { AREA_TOLERANCE, centroid, contains, matchFields } from "./match"
import { groupRecords, likelyWork, machineName } from "./records"
import { drawCoverage } from "./coverage"
import {
  buildFrame,
  buildHandover,
  buildJobRecord,
  buildLayer,
  drawWidth,
  widthText,
  workName,
  type AgskanRecord,
  type FieldLink,
} from "./handover"
import type { JobFull } from "./jobs"

const square = (west: number, south: number, size: number) => ({
  type: "Polygon",
  coordinates: [
    [
      [west, south],
      [west + size, south],
      [west + size, south + size],
      [west, south + size],
      [west, south],
    ],
  ],
})

function record(over: Partial<AgskanRecord> = {}): AgskanRecord {
  return {
    id: "rec-1",
    source: "spray_records",
    trailId: "trail-1",
    fieldId: "field-1",
    fieldName: "Top Paddock",
    startTime: "2026-06-01T00:00:00+00:00",
    endTime: "2026-06-01T04:00:00+00:00",
    durationSeconds: 4 * 3600,
    areaHa: 100,
    distanceKm: 40,
    operatorName: "Sam",
    vehicleType: "SelfPropelledBoomspray",
    machine: "Self-propelled boomspray",
    swathWidth: 36,
    intervals: [],
    path: null,
    ...over,
  }
}

const link: FieldLink = {
  agskanFieldId: "field-1",
  agworldFieldId: "FLD-AU-1",
  boundaryId: "FLB-AU-1",
  name: "Top Paddock",
  farmName: "Home",
  areaHa: 110,
  productionYear: 2026,
  cropType: "Wheat",
  boundary: square(117, -31, 0.01),
}

function plan(areaHa: number): JobFull {
  const line = (
    id: string,
    kind: "product" | "seeding" | "operation",
    refId: string | null,
  ) => ({
    id,
    kind,
    name: id,
    rate: { scalar: 2, units: "L/ha" },
    mixMethod: null,
    total: null,
    unitCost: null,
    totalCost: null,
    sortOrder: null,
    refId,
    refType: null,
    raw: {},
  })
  return {
    row: {
      id: "PLN-AU-1",
      kind: "plan",
      name: "Knockdown",
      status: "todo",
      number: "12",
    } as any,
    resource: {
      attributes: {
        tank_size: { scalar: 6000, units: "L" },
        nozzle_type: null,
      },
    },
    area: { scalar: areaHa, units: "ha" },
    comments: null,
    spray: [],
    costs: [],
    fields: [
      {
        id: "AFD-1",
        name: "Top Paddock",
        area: areaHa,
        areaRatio: 1,
        boundaryId: "FLB-AU-1",
        seasonId: null,
        raw: {},
      },
    ],
    lines: [
      line("a", "product", "PRD-1"),
      line("b", "operation", "OPR-1"),
      line("c", "product", "PRD-2"),
      line("d", "product", null),
    ],
    operators: [],
    assets: [],
    weather: [],
    problems: [],
    parent: null,
    children: [],
    missing: 0,
  }
}

describe("format", () => {
  it("reads numbers out of Agworld quantities", () => {
    expect(scalar({ scalar: "12.5", units: "ha" })).toBe(12.5)
    expect(scalar("")).toBeNull()
    expect(scalar({ scalar: "x", units: "ha" })).toBeNull()
  })

  it("writes money with no cents or two, never one", () => {
    expect(money(3054)).toBe("$3,054")
    expect(money(3796.8)).toBe("$3,796.80")
    expect(qty({ scalar: 25.45, units: "dollar/ha" })).toBe("$25.45/ha")
    expect(qty({ scalar: 0.509, units: "dollar/L" }, 3)).toBe("$0.509/L")
  })

  it("shows a missing or zero cost as a dash", () => {
    expect(cost(null)).toBe("–")
    expect(cost({ scalar: 0, units: "dollar" })).toBe("–")
  })

  it("writes quantities and durations plainly", () => {
    expect(qty({ scalar: 120, units: "ha" })).toBe("120 ha")
    expect(fmtDuration(3 * 3600 + 35 * 60)).toBe("3h 35m")
    expect(fmtDuration(45 * 60)).toBe("45m")
    expect(fmtDuration(null)).toBe("–")
  })

  it("tells a job kind from its id, and a date-only job from a timed one", () => {
    expect(kindOfId("WOR-AU-01ABC")).toBe("work_order")
    expect(kindOfId("XYZ-1")).toBeNull()
    expect(isDateOnly("2026-06-01T00:00:00Z", "2026-06-01T00:00:00Z")).toBe(
      true,
    )
    expect(isDateOnly("2026-06-01T00:00:00Z", "2026-06-01T04:00:00Z")).toBe(
      false,
    )
  })
})

describe("matching fields by shape", () => {
  it("finds the centre of a shape and whether a point is inside it", () => {
    const c = centroid(square(0, 0, 2))
    expect(c?.[0]).toBeCloseTo(1)
    expect(c?.[1]).toBeCloseTo(1)
    expect(contains(square(0, 0, 2), [1, 1])).toBe(true)
    expect(contains(square(0, 0, 2), [3, 1])).toBe(false)
  })

  it("respects holes", () => {
    const withHole = {
      type: "Polygon",
      coordinates: [
        square(0, 0, 4).coordinates[0],
        square(1, 1, 2).coordinates[0],
      ],
    }
    expect(contains(withHole, [2, 2])).toBe(false)
    expect(contains(withHole, [0.5, 0.5])).toBe(true)
  })

  it("matches by shape first, whatever the names say", () => {
    const [m] = matchFields(
      [
        {
          id: "aw",
          name: "North 40",
          boundary: square(10, 10, 1),
          areaHa: 100,
        },
      ],
      [
        {
          id: "far",
          name: "North 40",
          boundary: square(50, 50, 1),
          areaHa: 100,
        },
        {
          id: "near",
          name: "Renamed",
          boundary: square(10.05, 10.05, 1),
          areaHa: 103,
        },
      ],
    )
    expect(m.agskanId).toBe("near")
    expect(m.how).toBe("shape")
    expect(m.areaDiff).toBeCloseTo(0.03)
    expect(Math.abs(m.areaDiff ?? 1)).toBeLessThan(AREA_TOLERANCE)
  })

  it("falls back to an exact name, and reports no match otherwise", () => {
    const out = matchFields(
      [
        { id: "a", name: " top  paddock ", boundary: null, areaHa: 50 },
        { id: "b", name: "Nowhere", boundary: null, areaHa: 50 },
      ],
      [{ id: "s", name: "Top Paddock", boundary: square(0, 0, 1), areaHa: 50 }],
    )
    expect(out[0]).toMatchObject({ agskanId: "s", how: "name" })
    expect(out[1]).toMatchObject({ agskanId: null, how: null, areaDiff: null })
  })
})

describe("joining trail records into jobs", () => {
  it("names machines and guesses the work", () => {
    expect(machineName("SelfPropelledBoomspray")).toBe(
      "Self-propelled boomspray",
    )
    expect(machineName("SomeNewThing")).toBe("Some new thing")
    expect(likelyWork("HeaderDuals")).toBe("Harvest")
    expect(likelyWork("FourWheelDriveChaserBin")).toBe("Harvest (chaser)")
    expect(likelyWork("Pointer")).toBe("Other")
  })

  it("joins the same work in the same field across machines and days", () => {
    const header = { vehicleType: "HeaderDuals", machine: "Header" }
    const jobs = groupRecords([
      record({
        id: "a",
        ...header,
        swathWidth: 12,
        areaHa: 60,
        operatorName: "Alex",
      }),
      record({
        id: "b",
        ...header,
        swathWidth: 15,
        areaHa: 40,
        operatorName: "Jo",
        startTime: "2026-06-02T00:00:00+00:00",
        endTime: "2026-06-02T03:00:00+00:00",
        durationSeconds: 3 * 3600,
      }),
    ])
    expect(jobs).toHaveLength(1)
    const [job] = jobs
    expect(job.id).toBe("a")
    expect(job.parts).toHaveLength(2)
    expect(job.areaHa).toBe(100)
    expect(job.durationSeconds).toBe(7 * 3600)
    expect(job.endTime).toBe("2026-06-02T03:00:00+00:00")
    expect(job.operatorName).toBe("Alex, Jo")
    expect(job.machine).toBe("Header 12 m + Header 15 m")
    expect(job.swathWidth).toBeNull()
    expect(drawWidth(job)).toBe(13.5)
    expect(widthText(job)).toBe("12 m and 15 m")
    expect(workName(job)).toBe("Harvest")
    expect(job.intervals).toHaveLength(2)
  })

  it("keeps different work, different fields and far-apart dates separate", () => {
    const jobs = groupRecords([
      record({ id: "spray" }),
      record({ id: "harvest", vehicleType: "HeaderDuals" }),
      record({ id: "other-field", fieldId: "field-2" }),
      record({
        id: "later",
        startTime: "2026-06-20T00:00:00+00:00",
        endTime: "2026-06-20T02:00:00+00:00",
      }),
    ])
    expect(jobs).toHaveLength(4)
    expect(jobs.every((j) => !j.parts)).toBe(true)
    // Newest first.
    expect(jobs[0].id).toBe("later")
  })
})

describe("what would be sent to Agworld", () => {
  const base = { link, users: [], assets: [], areaChoice: "measured" as const }

  it("builds a stand-alone actual when no job is picked", () => {
    const out = buildHandover({ ...base, record: record(), job: null })
    const actual = out.body.data.attributes.actual
    expect(out.body.data.type).toBe("actual-requests")
    expect(out.body.data.attributes.idempotency_key).toBe("agskan-record-rec-1")
    expect(actual.attributes.started_at).toBe("2026-06-01T00:00:00+00:00")
    expect(actual.attributes.completed_at).toBe("2026-06-01T04:00:00+00:00")
    expect(actual.relationships.parent).toBeUndefined()
    expect(actual.relationships.fields.data[0].attributes.area).toEqual({
      scalar: 100,
      units: "ha",
    })
    expect(
      actual.relationships.fields.data[0].relationships.field_boundary.data.id,
    ).toBe("FLB-AU-1")
    expect(actual.attributes.name).toBe("Spraying - Top Paddock")
    expect(out.sendable).toBe(true)
    expect(out.planAfter).toBe("none")
  })

  it("copies the plan's inputs with one unbroken sort order, and leaves out lines with no catalogue item", () => {
    const out = buildHandover({ ...base, record: record(), job: plan(102) })
    const rel = out.body.data.attributes.actual.relationships
    expect(rel.parent.data).toEqual({ type: "plans", id: "PLN-AU-1" })
    const orders = [...rel.product_applications.data, ...rel.operations.data]
      .map((l: any) => l.attributes.sort_order)
      .sort()
    expect(orders).toEqual([0, 1, 2])
    expect(rel.product_applications.data).toHaveLength(2)
    expect(rel.seedings).toBeUndefined()
    expect(out.warnings.some((w) => w.text.includes("no catalogue item"))).toBe(
      true,
    )
  })

  it("carries spray set-up across but never sends an empty value", () => {
    const attrs = buildHandover({ ...base, record: record(), job: plan(102) })
      .body.data.attributes.actual.attributes
    expect(attrs.tank_size).toEqual({ scalar: 6000, units: "L" })
    expect("nozzle_type" in attrs).toBe(false)
  })

  it("applies Agworld's 95% rule to say whether the plan would close", () => {
    expect(
      buildHandover({ ...base, record: record(), job: plan(102) }).planAfter,
    ).toBe("closed_fully")
    const short = buildHandover({
      ...base,
      record: record({ areaHa: 50 }),
      job: plan(102),
    })
    expect(short.planAfter).toBe("in_progress")
    const whole = buildHandover({
      ...base,
      areaChoice: "whole",
      record: record({ areaHa: 50 }),
      job: plan(102),
    })
    expect(whole.planAfter).toBe("closed_fully")
    expect(whole.area.sent).toBe(102)
    expect(whole.comments).toContain("Measured area: 50 ha of 102 ha.")
  })

  it("refuses a record with no finish time or no matched boundary", () => {
    expect(
      buildHandover({ ...base, record: record({ endTime: null }), job: null })
        .sendable,
    ).toBe(false)
    const unmatched = buildHandover({
      ...base,
      link: { ...link, boundaryId: null },
      record: record(),
      job: null,
    })
    expect(unmatched.sendable).toBe(false)
  })

  it("links an operator or machine only when Agworld knows the name", () => {
    const out = buildHandover({
      ...base,
      record: record(),
      job: null,
      users: [{ id: "USR-1", name: "sam" }],
      assets: [{ id: "AST-1", name: "Other machine" }],
    })
    const rel = out.body.data.attributes.actual.relationships
    expect(rel.operator_users.data[0].relationships.operator_user.data.id).toBe(
      "USR-1",
    )
    expect(rel.assets).toBeUndefined()
  })

  it("gives a joined job its own idempotency key", () => {
    const [job] = groupRecords([record({ id: "a" }), record({ id: "b" })])
    const out = buildHandover({ ...base, record: job, job: null })
    expect(out.body.data.attributes.idempotency_key).toBe("agskan-record-a-x2")
    expect(out.comments).toContain("Joined from 2 AgSKAN trail records.")
  })

  it("builds the plain record, the info card and the coverage layer", () => {
    const input = { ...base, record: record(), job: null }
    const plain = buildJobRecord(input)
    expect(plain.schema).toBe("agskan.field-record/1")
    expect(plain.area_covered_ha).toBe(100)
    expect(plain.average_speed_kmh).toBe(10)

    const frame = buildFrame(input, [117.005, -30.995])
    expect(frame.data.type).toBe("frames")
    expect(frame.data.attributes.contexts[0]).toMatchObject({
      type: "location",
      lat: -30.995,
      lng: 117.005,
    })

    const layer = buildLayer(input, {
      west: 117,
      south: -31,
      east: 117.01,
      north: -30.99,
    })
    expect(layer.data.type).toBe("layers")
    expect(layer.data.attributes.category).toBe("Machinery Data")
    expect(layer.data.attributes.legend_data[0]).toMatchObject({
      label: "Covered",
      area_scalar: 100,
    })
  })
})

describe("coverage picture", () => {
  it("lays the field and trail out with the trail as wide as the machine", () => {
    const pic = drawCoverage({
      boundary: square(117, -31, 0.01),
      path: {
        type: "LineString",
        coordinates: [
          [117.002, -30.998],
          [117.008, -30.998],
        ],
      },
      swathM: 36,
      width: 600,
    })
    expect(pic).not.toBeNull()
    expect(pic!.field.startsWith("M")).toBe(true)
    expect(pic!.trail.startsWith("M")).toBe(true)
    // 0.01° of latitude is about 1,113 m and fills about 576 units, so 36 m is about 19 units wide.
    expect(pic!.stroke).toBeGreaterThan(15)
    expect(pic!.stroke).toBeLessThan(23)
  })

  it("returns nothing when there is no shape at all", () => {
    expect(drawCoverage({ boundary: null, path: null, swathM: 12 })).toBeNull()
  })
})
