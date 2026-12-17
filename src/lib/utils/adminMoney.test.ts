import { describe, expect, it } from "vitest"
import type { MoneyExpense } from "$lib/api/adminMoneyApi"
import {
  balanceTicks,
  compareExpenses,
  moneyForecast,
  parseMoney,
} from "./adminMoney"

const expense = (over: Partial<MoneyExpense> = {}): MoneyExpense => ({
  id: "e1",
  label: "Rent",
  amount_cents: 1_000_00,
  repeats: "monthly",
  month: "2027-01-01",
  ...over,
})

const months = ["2026-12", "2027-01", "2027-02"].map((key) => ({
  key,
  income: 500_00,
  sims: 100_00,
}))

describe("moneyForecast", () => {
  it("carries each month on from the last", () => {
    const points = moneyForecast(1_000_00, months, [])
    expect(points.map((p) => p.balance)).toEqual([1400_00, 1800_00, 2200_00])
  })

  it("repeats monthly expenses from their first month, and can go negative", () => {
    const points = moneyForecast(0, months, [expense()])
    expect(points.map((p) => p.balance)).toEqual([400_00, -200_00, -800_00])
  })

  it("takes a one-off from its own month only", () => {
    const tyres = expense({ label: "Tyres", repeats: "once" })
    const points = moneyForecast(0, months, [tyres])
    expect(points.map((p) => p.expenses.length)).toEqual([0, 1, 0])
    expect(points[2].balance).toBe(200_00)
  })

  it("keeps repeating one that started before the forecast", () => {
    const old = expense({ month: "2026-03-01" })
    const past = expense({ month: "2026-03-01", repeats: "once" })
    const points = moneyForecast(0, months, [old, past])
    expect(points.map((p) => p.expenses.length)).toEqual([1, 1, 1])
  })
})

describe("expenses", () => {
  it("lists monthly ones first, biggest first, then one-offs by month", () => {
    const list = [
      expense({ label: "Late", repeats: "once", month: "2027-05-01" }),
      expense({ label: "Small", amount_cents: 5 }),
      expense({ label: "Early", repeats: "once", month: "2027-02-01" }),
      expense({ label: "Big" }),
    ]
    expect(list.sort(compareExpenses).map((e) => e.label)).toEqual([
      "Big",
      "Small",
      "Early",
      "Late",
    ])
  })
})

describe("parseMoney", () => {
  it("reads what people type", () => {
    expect(parseMoney("$21,000")).toBe(21_000_00)
    expect(parseMoney(" 99.5 ")).toBe(99_50)
    expect(parseMoney("19.99")).toBe(19_99)
    expect(parseMoney("-300")).toBe(-300_00)
    expect(parseMoney("0")).toBe(0)
  })

  it("turns down anything else", () => {
    for (const text of ["", "abc", "1.2.3", "10.999", "-", "1e5"])
      expect(parseMoney(text)).toBeNull()
  })
})

describe("balanceTicks", () => {
  it("always includes zero and covers the line", () => {
    for (const [low, high] of [
      [2_000_00, 80_000_00],
      [-5_300_00, 21_000_00],
      [-900_00, -20_00],
      [0, 0],
    ]) {
      const ticks = balanceTicks(low, high)
      expect(ticks).toContain(0)
      expect(ticks[0]).toBeLessThanOrEqual(Math.min(0, low))
      expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(Math.max(0, high))
      expect(ticks.length).toBeLessThanOrEqual(7)
    }
  })
})
