// src/lib/utils/adminMoney.ts
// Works out the money forecast on the Billing tab. Money is in AUD cents, and
// months are "2027-03".
import type { MoneyExpense } from "$lib/api/adminMoneyApi"

export interface MoneyMonth {
  key: string
  /** Client payments expected. */
  income: number
  sims: number
}

export interface MoneyPoint extends MoneyMonth {
  expenses: { label: string; amount: number }[]
  /** Left at the end of the month. */
  balance: number
}

export const expenseMonth = (e: MoneyExpense) => e.month.slice(0, 7)

/** Whether an expense is paid in a month. */
export function paidIn(expense: MoneyExpense, key: string): boolean {
  const month = expenseMonth(expense)
  return expense.repeats === "once" ? month === key : month <= key
}

/** Each month carries on from what the one before it left. */
export function moneyForecast(
  starting: number,
  months: MoneyMonth[],
  expenses: MoneyExpense[],
): MoneyPoint[] {
  let balance = starting
  return months.map((month) => {
    const paid = expenses
      .filter((e) => paidIn(e, month.key))
      .sort(compareExpenses)
      .map((e) => ({ label: e.label, amount: e.amount_cents }))
    balance +=
      month.income - month.sims - paid.reduce((sum, e) => sum + e.amount, 0)
    return { ...month, expenses: paid, balance }
  })
}

/** Monthly ones first, then one-offs in order. */
export function compareExpenses(a: MoneyExpense, b: MoneyExpense): number {
  if (a.repeats !== b.repeats) return a.repeats === "monthly" ? -1 : 1
  if (a.repeats === "once" && a.month !== b.month)
    return a.month < b.month ? -1 : 1
  return b.amount_cents - a.amount_cents || a.label.localeCompare(b.label)
}

/** "$1,250.50" or "-300" to cents. Null if it isn't an amount. */
export function parseMoney(input: string): number | null {
  const text = input.replace(/[$,\s]/g, "").replace(/^[−–]/, "-")
  if (!/^-?(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(text)) return null
  const cents = Math.round(Number(text) * 100)
  return Math.abs(cents) <= 100_000_000_00 ? cents || 0 : null
}

/** Round numbers covering `low` to `high`, always with 0 in them. */
export function balanceTicks(low: number, high: number): number[] {
  const min = Math.min(0, low)
  const max = Math.max(0, high)
  const span = max - min || 1
  const power = 10 ** Math.floor(Math.log10(span / 4))
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => span / s <= 4) ??
    10 * power
  const first = Math.floor(min / step)
  const last = Math.max(first + 1, Math.ceil(max / step))
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step)
}
