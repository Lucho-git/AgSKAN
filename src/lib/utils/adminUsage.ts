// src/lib/utils/adminUsage.ts
// Breaks one client's live map data down by day, week, month and map. Days are
// "2026-12-16" in UTC, the way Supabase bills them.
import type { UsageDay } from "$lib/api/adminCostsApi"
import type { ChartColumn } from "$lib/utils/adminChart"
import { formatMoney } from "$lib/utils/adminBilling"
import { realtimeCost } from "$lib/utils/adminCosts"

const DAY_MS = 24 * 60 * 60 * 1000
const DAYS = 30
const WEEKS = 53

export interface UsageTotal {
  messages: number
  trail: number
  /** Most on one map in a day. Null when not known. */
  people: number | null
}

const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export function usageTotal(rows: UsageDay[]): UsageTotal {
  const total: UsageTotal = { messages: 0, trail: 0, people: null }
  for (const row of rows) {
    total.messages += row.messages
    total.trail += row.trail_messages
    if (row.people !== null)
      total.people = Math.max(total.people ?? 0, row.people)
  }
  return total
}

function groupBy(rows: UsageDay[], key: (row: UsageDay) => string) {
  const groups = new Map<string, UsageDay[]>()
  for (const row of rows) {
    const group = groups.get(key(row))
    if (group) group.push(row)
    else groups.set(key(row), [row])
  }
  return groups
}

/** "1.2M", "340k", "900". */
export function formatMessages(n: number): string {
  if (n >= 999_500) {
    const millions = n / 1_000_000
    return `${+millions.toFixed(millions < 10 ? 1 : 0)}M`
  }
  return n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n))
}

export const usageCost = (messages: number) =>
  formatMoney(Math.round(realtimeCost(messages)))

function column(label: string, title: string, rows: UsageDay[]): ChartColumn {
  const { messages, trail, people } = usageTotal(rows)
  return {
    label,
    title,
    values: [messages - trail, trail],
    note: messages
      ? `About ${usageCost(messages)}${people ? `, ${new Set(rows.map((r) => r.day)).size > 1 ? "up to " : ""}${people} ${people === 1 ? "person" : "people"}` : ""}`
      : "No use",
  }
}

/** The last 30 days, with a date under every seventh. */
export function dailyColumns(
  rows: UsageDay[],
  formatDate: (day: string) => string,
  now: number = Date.now(),
): ChartColumn[] {
  const byDay = groupBy(rows, (r) => r.day)
  return Array.from({ length: DAYS }, (_, i) => {
    const day = toDay(now - (DAYS - 1 - i) * DAY_MS)
    const label =
      i % 7 === 0
        ? new Date(day).toLocaleDateString("en-AU", {
            day: "numeric",
            month: "short",
            timeZone: "UTC",
          })
        : ""
    return column(label, formatDate(day), byDay.get(day) ?? [])
  })
}

/** The past year in weeks ending today, named by month. */
export function weeklyColumns(
  rows: UsageDay[],
  formatDate: (day: string) => string,
  now: number = Date.now(),
): ChartColumn[] {
  const start = Date.parse(toDay(now)) - (WEEKS * 7 - 1) * DAY_MS
  const weekOf = (day: string) =>
    Math.floor((Date.parse(day) - start) / (7 * DAY_MS))
  const byWeek = groupBy(rows, (r) => String(weekOf(r.day)))
  return Array.from({ length: WEEKS }, (_, i) => {
    const first = start + i * 7 * DAY_MS
    const last = new Date(first + 6 * DAY_MS)
    const label =
      last.getUTCDate() <= 7
        ? last.toLocaleDateString("en-AU", { month: "narrow", timeZone: "UTC" })
        : ""
    return column(
      label,
      `Week of ${formatDate(toDay(first))}`,
      byWeek.get(String(i)) ?? [],
    )
  })
}

export interface UsageGroup extends UsageTotal {
  name: string
}

/** Newest first. */
export function usageByMonth(rows: UsageDay[]): UsageGroup[] {
  return [...groupBy(rows, (r) => r.day.slice(0, 7))]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, group]) => ({
      name: new Date(`${month}-01`).toLocaleDateString("en-AU", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
      ...usageTotal(group),
    }))
}

/** Most used first. */
export function usageByMap(rows: UsageDay[]): UsageGroup[] {
  return [...groupBy(rows, (r) => r.map_id).values()]
    .map((group) => ({
      name: group[0].map_name?.trim() || "Unnamed map",
      ...usageTotal(group),
    }))
    .sort((a, b) => b.messages - a.messages)
}

/** The day with the most messages across all their maps. */
export function busiestDay(
  rows: UsageDay[],
): { day: string; messages: number } | null {
  let best: { day: string; messages: number } | null = null
  for (const [day, group] of groupBy(rows, (r) => r.day)) {
    const { messages } = usageTotal(group)
    if (messages > (best?.messages ?? 0)) best = { day, messages }
  }
  return best
}
