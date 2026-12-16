import { describe, expect, it } from "vitest"
import type { BillingActivityRow } from "$lib/api/adminBillingApi"
import {
  WEEKS,
  latestSeason,
  monthlyUse,
  riskReason,
  summariseActivity,
  weekColumns,
  weeklyTotals,
} from "./adminActivity"

const now = Date.parse("2026-12-16T03:00:00Z")
const row = (over: Partial<BillingActivityRow> = {}): BillingActivityRow => ({
  user_id: "u",
  joined_at: "2025-03-02T00:00:00Z",
  last_sign_in: null,
  last_used: null,
  days: {},
  ...over,
})
/** `count` days of use ending on `last`. */
const run = (last: string, count: number, people = [1]) => ({
  last_used: last,
  days: Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      new Date(Date.parse(last) - i * 86400000).toISOString().slice(0, 10),
      people,
    ]),
  ),
})

describe("renewal risk", () => {
  const risk = (over: Partial<BillingActivityRow>) =>
    summariseActivity(row(over), now).risk

  it("flags clients with nothing in 6 months, or ever", () => {
    expect(risk({})).toBe("inactive")
    expect(risk(run("2026-05-26", 20))).toBe("inactive")
  })
  it("flags clients who hardly use it, or stopped 2 months ago", () => {
    expect(risk(run("2026-12-10", 4))).toBe("low")
    expect(risk(run("2026-09-20", 40))).toBe("low")
    const reason = (last: string, days: number) =>
      riskReason(summariseActivity(row(run(last, days)), now))
    expect(reason("2026-12-10", 4)).toBe("Used 4 days in 6 months")
    expect(reason("2026-09-20", 40)).toBe("Not used in 2 months")
  })
  it("leaves regular and brand new clients alone", () => {
    expect(risk(run("2026-12-10", 30))).toBe("ok")
    expect(risk({ joined_at: "2026-12-01T00:00:00Z" })).toBe("new")
  })
})

describe("seasons", () => {
  it("uses the latest one that has started", () => {
    expect(latestSeason("harvest", now)).toEqual({
      label: "Harvest 2026",
      from: "2026-10-01",
      to: "2026-12-31",
    })
    const march = Date.parse("2027-03-01")
    expect(latestSeason("seeding", march).label).toBe("Seeding 2026")
    expect(latestSeason("harvest", march).label).toBe("Harvest 2026")
  })
  it("counts days and the busiest day", () => {
    const a = summariseActivity(
      row({
        last_used: "2026-11-02",
        days: { "2026-05-01": [1], "2026-11-01": [1, 2, 3], "2026-11-02": [2] },
      }),
      now,
    )
    expect(a.seeding).toMatchObject({ days: 1, peak: 1 })
    expect(a.harvest).toMatchObject({ days: 2, peak: 3 })
    expect(a).toMatchObject({ people: 3, peak: 3, peakDate: "2026-11-01" })
    expect(a.average).toBeCloseTo(5 / 3)
  })
  it("doesn't blame clients for a season before they joined", () => {
    const a = summariseActivity(row({ joined_at: "2026-09-29T00:00:00Z" }), now)
    expect(a.seeding.beforeJoined).toBe(true)
    expect(a.harvest.beforeJoined).toBe(false)
  })
})

it("totals weeks without counting a person twice", () => {
  const a = summariseActivity(
    row({ days: { "2026-12-14": [1, 2], "2026-12-15": [2, 3] } }),
    now,
  )
  const weeks = weeklyTotals([a, a], now)
  expect(weeks).toHaveLength(WEEKS)
  expect(weeks[WEEKS - 1]).toEqual({
    start: "2026-12-14",
    people: 6,
    clients: 2,
  })
  expect(a.weeks[WEEKS - 1]).toBe(2)
})

it("summarises the last 12 months", () => {
  const months = monthlyUse({ "2026-12-01": [1], "2026-12-02": [1, 2] }, now)
  expect(months[0].key).toBe("2026-01")
  expect(months[11]).toEqual({
    key: "2026-12",
    days: 2,
    peak: 2,
    average: 1.5,
    people: 2,
  })
})

describe("weekColumns", () => {
  it("counts different people in each week", () => {
    const at = Date.UTC(2026, 11, 16)
    const activity = summariseActivity(
      {
        user_id: "u1",
        joined_at: null,
        last_sign_in: null,
        last_used: "2026-12-15",
        days: { "2026-12-14": [1, 2], "2026-12-15": [2, 3] },
      },
      at,
    )
    const columns = weekColumns(activity, (d) => d, "short", at)
    expect(columns).toHaveLength(WEEKS)
    expect(columns[WEEKS - 1]).toMatchObject({
      title: "Week of 2026-12-14",
      values: [3],
      note: "Used on 2 days",
    })
    expect(columns[WEEKS - 2].values).toEqual([0])
    expect(columns.filter((c) => c.label).length).toBeGreaterThanOrEqual(12)
  })
})
