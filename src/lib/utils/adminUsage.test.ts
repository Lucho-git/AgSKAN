import { describe, expect, it } from "vitest"
import type { UsageDay } from "$lib/api/adminCostsApi"
import {
  busiestDay,
  dailyColumns,
  formatMessages,
  usageByMap,
  usageByMonth,
  usageTotal,
  weeklyColumns,
} from "./adminUsage"

const NOW = Date.parse("2026-12-16T07:30:00Z")
const same = (d: string) => d

const row = (
  day: string,
  messages: number,
  extra: Partial<UsageDay> = {},
): UsageDay => ({
  map_id: "a",
  map_name: "Home",
  day,
  messages,
  trail_messages: 0,
  people: null,
  ...extra,
})

describe("live map data breakdown", () => {
  it("adds up messages and keeps the most people in a day", () => {
    expect(
      usageTotal([
        row("2026-12-15", 100, { trail_messages: 30, people: 4 }),
        row("2026-12-16", 50, { trail_messages: 10, people: 6 }),
        row("2026-12-14", 5),
      ]),
    ).toEqual({ messages: 155, trail: 40, people: 6 })
    expect(usageTotal([row("2026-12-14", 5)]).people).toBeNull()
  })

  it("shows 30 days ending today, joining maps and leaving gaps empty", () => {
    const columns = dailyColumns(
      [
        row("2026-12-16", 1_000_000, { trail_messages: 250_000, people: 1 }),
        row("2026-12-16", 1_000_000, { map_id: "b" }),
        row("2026-11-16", 9),
      ],
      same,
      NOW,
    )
    expect(columns).toHaveLength(30)
    expect(columns[0].title).toBe("2026-11-17")
    expect(columns[0].note).toBe("No use")
    expect(columns[29]).toMatchObject({
      title: "2026-12-16",
      values: [1_750_000, 250_000],
      note: "About $7.50, 1 person",
    })
  })

  it("puts every day of the year in one week", () => {
    const days = Array.from({ length: 365 }, (_, i) =>
      row(new Date(NOW - i * 86_400_000).toISOString().slice(0, 10), 1),
    )
    const columns = weeklyColumns(days, same, NOW)
    expect(columns).toHaveLength(53)
    expect(columns.reduce((sum, c) => sum + c.values[0], 0)).toBe(365)
    expect(columns[52].values[0]).toBe(7)
    const week = weeklyColumns(
      [
        row("2026-12-15", 1, { people: 3 }),
        row("2026-12-16", 1, { people: 5 }),
      ],
      same,
      NOW,
    )
    expect(week[52].note).toBe("About $0.00, up to 5 people")
  })

  it("groups by month and by map", () => {
    const rows = [
      row("2026-11-30", 10),
      row("2026-12-01", 20, { map_id: "b", map_name: " " }),
      row("2026-12-02", 5),
    ]
    expect(usageByMonth(rows).map((m) => [m.name, m.messages])).toEqual([
      ["December 2026", 25],
      ["November 2026", 10],
    ])
    expect(usageByMap(rows).map((m) => [m.name, m.messages])).toEqual([
      ["Unnamed map", 20],
      ["Home", 15],
    ])
  })

  it("finds the busiest day across maps", () => {
    expect(
      busiestDay([
        row("2026-12-01", 30),
        row("2026-12-02", 20),
        row("2026-12-02", 20, { map_id: "b" }),
      ]),
    ).toEqual({ day: "2026-12-02", messages: 40 })
    expect(busiestDay([])).toBeNull()
  })

  it("shortens large counts", () => {
    expect(
      [900, 1000, 340_400, 999_600, 1_240_000, 59_000_000].map(formatMessages),
    ).toEqual(["900", "1k", "340k", "1M", "1.2M", "59M"])
  })
})
