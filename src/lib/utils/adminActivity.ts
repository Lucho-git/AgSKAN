// src/lib/utils/adminActivity.ts
// How much paying clients use AgSKAN, and who may not renew. All dates are UTC
// days ("2026-06-08"), matching how the database logs them.
import type {
  BillingActivityRow,
  BillingClient,
} from "$lib/api/adminBillingApi"
import type { ChartColumn } from "$lib/utils/adminChart"

const DAY_MS = 24 * 60 * 60 * 1000
export const WEEKS = 53

/** GPS use is logged daily from here. Earlier days only show trails and markers. */
export const GPS_LOG_START = "2026-06-08"
const INACTIVE_DAYS = 183
const LOW_USE_DAYS = 10
const QUIET_DAYS = 60
const NEW_CLIENT_DAYS = 30

const SEASONS = {
  seeding: { name: "Seeding", firstMonth: 4, lastMonth: 6 },
  harvest: { name: "Harvest", firstMonth: 10, lastMonth: 12 },
} as const
export type Season = keyof typeof SEASONS

/** inactive: nothing in 6 months. low: hardly used. new: just joined. */
export type ActivityRisk = "inactive" | "low" | "new" | "ok"

export interface SeasonUse {
  label: string
  days: number
  peak: number
  /** The season was over before they signed up. */
  beforeJoined: boolean
}

export interface MonthUse {
  key: string
  days: number
  peak: number
  average: number
  people: number
}

export interface ClientActivity {
  joined: string | null
  lastSignIn: string | null
  lastUsed: string | null
  risk: ActivityRisk
  /** Totals for the past 365 days. */
  daysUsed: number
  recentDays: number
  people: number
  peak: number
  peakDate: string | null
  /** People using it on a day it was used. */
  average: number
  seeding: SeasonUse
  harvest: SeasonUse
  /** Most people in one day, for each of the last 53 weeks. */
  weeks: number[]
  days: Record<string, number[]>
}

export const toMs = (day: string) => Date.parse(`${day}T00:00:00Z`)
export const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Monday of the first week shown. The last week shown is the current one. */
export function firstWeek(now: number): number {
  const today = toMs(toDay(now))
  const sinceMonday = (new Date(today).getUTCDay() + 6) % 7
  return today - (sinceMonday + (WEEKS - 1) * 7) * DAY_MS
}

/** The latest seeding or harvest that has started. */
export function latestSeason(season: Season, now: number) {
  const { name, firstMonth, lastMonth } = SEASONS[season]
  const date = new Date(now)
  const started = date.getUTCMonth() + 1 >= firstMonth
  const year = date.getUTCFullYear() - (started ? 0 : 1)
  return {
    label: `${name} ${year}`,
    from: toDay(Date.UTC(year, firstMonth - 1, 1)),
    to: toDay(Date.UTC(year, lastMonth, 0)),
  }
}

function usage(entries: [string, number[]][]) {
  const counts = entries.map(([, people]) => people.length)
  return {
    days: entries.length,
    peak: Math.max(0, ...counts),
    average: counts.length
      ? counts.reduce((sum, n) => sum + n, 0) / counts.length
      : 0,
    people: new Set(entries.flatMap(([, people]) => people)).size,
  }
}

function riskOf(
  lastUsed: string | null,
  joined: string | null,
  recentDays: number,
  now: number,
): ActivityRisk {
  const daysAgo = (day: string) => (now - toMs(day)) / DAY_MS
  if (recentDays < LOW_USE_DAYS && joined && daysAgo(joined) < NEW_CLIENT_DAYS)
    return "new"
  if (!lastUsed || daysAgo(lastUsed) > INACTIVE_DAYS) return "inactive"
  if (daysAgo(lastUsed) > QUIET_DAYS || recentDays < LOW_USE_DAYS) return "low"
  return "ok"
}

export function summariseActivity(
  row: BillingActivityRow,
  now: number = Date.now(),
): ClientActivity {
  const all = Object.entries(row.days).sort(([a], [b]) => a.localeCompare(b))
  const since = (days: number) => {
    const from = toDay(now - days * DAY_MS)
    return all.filter(([day]) => day > from)
  }
  const year = since(365)
  const total = usage(year)
  const recentDays = since(INACTIVE_DAYS).length
  const joined = row.joined_at?.slice(0, 10) ?? null

  const weekStart = firstWeek(now)
  const weeks: number[] = Array(WEEKS).fill(0)
  for (const [day, people] of all) {
    const week = Math.floor((toMs(day) - weekStart) / (7 * DAY_MS))
    if (week >= 0 && week < WEEKS)
      weeks[week] = Math.max(weeks[week], people.length)
  }

  const season = (key: Season): SeasonUse => {
    const { label, from, to } = latestSeason(key, now)
    const used = usage(all.filter(([day]) => day >= from && day <= to))
    return {
      label,
      days: used.days,
      peak: used.peak,
      beforeJoined: used.days === 0 && !!joined && joined > to,
    }
  }

  return {
    joined,
    lastSignIn: row.last_sign_in,
    lastUsed: row.last_used,
    risk: riskOf(row.last_used, joined, recentDays, now),
    daysUsed: total.days,
    recentDays,
    people: total.people,
    peak: total.peak,
    peakDate:
      year.find(([, people]) => people.length === total.peak)?.[0] ?? null,
    average: total.average,
    seeding: season("seeding"),
    harvest: season("harvest"),
    weeks,
    days: row.days,
  }
}

/** The 12 months up to this one, oldest first. */
export function monthlyUse(
  days: Record<string, number[]>,
  now: number = Date.now(),
): MonthUse[] {
  const date = new Date(now)
  return Array.from({ length: 12 }, (_, i) => {
    const first = Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth() - 11 + i,
      1,
    )
    const key = toDay(first).slice(0, 7)
    return {
      key,
      ...usage(Object.entries(days).filter(([day]) => day.startsWith(key))),
    }
  })
}

/** One chart column per week: how many different people used it. */
export function weekColumns(
  activity: ClientActivity,
  formatDate: (day: string) => string,
  monthStyle: "short" | "narrow" = "short",
  now: number = Date.now(),
): ChartColumn[] {
  const weekStart = firstWeek(now)
  const people = Array.from({ length: WEEKS }, () => new Set<number>())
  const days: number[] = Array(WEEKS).fill(0)
  for (const [day, ids] of Object.entries(activity.days)) {
    const week = Math.floor((toMs(day) - weekStart) / (7 * DAY_MS))
    if (week < 0 || week >= WEEKS) continue
    days[week]++
    ids.forEach((id) => people[week].add(id))
  }
  return people.map((set, i) => {
    const start = weekStart + i * 7 * DAY_MS
    // Named on the week the month starts in.
    const monthStart = new Date(start + 6 * DAY_MS)
    return {
      label:
        monthStart.getUTCDate() <= 7
          ? monthStart.toLocaleDateString("en-AU", {
              month: monthStyle,
              timeZone: "UTC",
            })
          : "",
      title: `Week of ${formatDate(toDay(start))}`,
      values: [set.size],
      note: `Used on ${days[i]} day${days[i] === 1 ? "" : "s"}`,
    }
  })
}

/** Different people, and clients, using AgSKAN in each week shown. */
export function weeklyTotals(
  activities: ClientActivity[],
  now: number = Date.now(),
): { start: string; people: number; clients: number }[] {
  const weekStart = firstWeek(now)
  const people = Array.from({ length: WEEKS }, () => new Set<string>())
  const clients = Array.from({ length: WEEKS }, () => new Set<number>())
  activities.forEach((activity, client) => {
    for (const [day, ids] of Object.entries(activity.days)) {
      const week = Math.floor((toMs(day) - weekStart) / (7 * DAY_MS))
      if (week < 0 || week >= WEEKS) continue
      clients[week].add(client)
      ids.forEach((id) => people[week].add(`${client}:${id}`))
    }
  })
  return people.map((set, i) => ({
    start: toDay(weekStart + i * 7 * DAY_MS),
    people: set.size,
    clients: clients[i].size,
  }))
}

export function riskReason(a: ClientActivity): string {
  if (a.risk === "inactive")
    return a.lastUsed ? "Not used in 6 months" : "Never used"
  if (a.risk === "low" && a.recentDays >= LOW_USE_DAYS)
    return "Not used in 2 months"
  if (a.risk === "low")
    return `Used ${a.recentDays} day${a.recentDays === 1 ? "" : "s"} in 6 months`
  return a.risk === "new" ? "New client" : ""
}

export function renewalDate(client: BillingClient): string | null {
  return (
    client.subscription?.nextInvoice?.dueAt ??
    client.subscription?.cancelAt ??
    null
  )
}

const RISK_ORDER: ActivityRisk[] = ["inactive", "low", "new", "ok"]

/** Who to call first: biggest risk, then whoever renews soonest. */
export function compareRisk(
  a: { client: BillingClient; activity: ClientActivity },
  b: { client: BillingClient; activity: ClientActivity },
): number {
  const renews = (c: BillingClient) => {
    const date = renewalDate(c)
    return date ? Date.parse(date) : Number.MAX_SAFE_INTEGER
  }
  return (
    RISK_ORDER.indexOf(a.activity.risk) - RISK_ORDER.indexOf(b.activity.risk) ||
    renews(a.client) - renews(b.client) ||
    a.client.name.localeCompare(b.client.name)
  )
}

// One green, stronger with more people. Same steps as the Clients tab heatmap.
// Written out in full so Tailwind keeps the classes.
export const HEAT = [
  { label: "None", class: "bg-contrast-content/10" },
  { label: "1", class: "bg-primary/30" },
  { label: "2–3", class: "bg-primary/50" },
  { label: "4–6", class: "bg-primary/75" },
  { label: "7+", class: "bg-primary" },
]
export function heatClass(people: number): string {
  const step = people <= 1 ? people : people <= 3 ? 2 : people <= 6 ? 3 : 4
  return HEAT[step].class
}
