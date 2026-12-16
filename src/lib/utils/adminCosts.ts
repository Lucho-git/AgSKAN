// src/lib/utils/adminCosts.ts
// What a client pays us against what their SIMs and live map data cost. Money
// is in AUD cents.
import type { BillingClient } from "$lib/api/adminBillingApi"
import type { ClientSim, RealtimeUsage, SimPlan } from "$lib/api/adminCostsApi"
import { formatMoney } from "$lib/utils/adminBilling"

const DAY_MS = 24 * 60 * 60 * 1000
const RENEWAL_SOON_DAYS = 30

export const SIM_PLANS: Record<
  SimPlan,
  { label: string; price: string; yearly: number }
> = {
  prepaid: { label: "Prepaid", price: "$200 a year", yearly: 200_00 },
  monthly: { label: "Month by month", price: "$20 a month", yearly: 240_00 },
}

// Supabase charges US$2.50 per million Realtime messages. The exchange rate is
// a round figure, which is close enough for an estimate.
const USD_CENTS_PER_MESSAGE = 250 / 1_000_000
const AUD_PER_USD = 1.5

export function realtimeCost(messages: number): number {
  return messages * USD_CENTS_PER_MESSAGE * AUD_PER_USD
}

/** Leaves out SIMs with no plan set. */
export function simsCost(sims: ClientSim[]): number {
  return sims.reduce(
    (sum, s) => sum + (s.plan ? SIM_PLANS[s.plan].yearly : 0),
    0,
  )
}

/** "$1,600.00 a year", noting any SIMs it can't price yet. */
export function simsCostLabel(sims: ClientSim[]): string {
  const unset = sims.filter((s) => !s.plan).length
  if (unset && unset === sims.length) return "no plans set"
  const cost = `${formatMoney(simsCost(sims))} a year`
  return unset ? `${cost}, ${unset} with no plan set` : cost
}

export function tabletCount(sims: ClientSim[]): number {
  return sims.filter((s) => s.tablet_id).length
}

/** "8 SIMs, 5 tablets". Empty when there are none. */
export function simsSummary(sims: ClientSim[]): string {
  if (!sims.length) return ""
  const tablets = tabletCount(sims)
  return [
    `${sims.length} SIM${sims.length === 1 ? "" : "s"}`,
    tablets ? `${tablets} tablet${tablets === 1 ? "" : "s"}` : "",
  ]
    .filter(Boolean)
    .join(", ")
}

/**
 * Prepaid SIMs stop working if nobody renews them. Month by month ones carry on
 * by themselves, so their date never needs chasing.
 */
export function simRenewal(
  sim: ClientSim,
  now: number = Date.now(),
): "overdue" | "soon" | "ok" {
  if (sim.plan !== "prepaid" || !sim.renews_on) return "ok"
  const today = new Date(now)
  const days =
    (Date.parse(sim.renews_on) -
      Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) /
    DAY_MS
  return days < 0 ? "overdue" : days <= RENEWAL_SOON_DAYS ? "soon" : "ok"
}

export const simsToRenew = (sims: ClientSim[], now: number = Date.now()) =>
  sims.filter((s) => simRenewal(s, now) !== "ok")

/** Digits with a leading 0, or "" if it can't be a phone number. */
export function cleanTelstraNumber(input: string): string {
  const digits = input.replace(/\D/g, "").replace(/^61(?=4\d{8}$)/, "0")
  return digits.length >= 8 && digits.length <= 15 ? digits : ""
}

export function formatTelstraNumber(digits: string): string {
  return digits.length === 10
    ? `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`
    : digits
}

export interface ClientCosts {
  /** A year of their subscription, from the next renewal. Null if none. */
  income: number | null
  sims: number
  /** Measured over the past year, or since measuring began. */
  realtime: number
  left: number | null
}

export function clientCosts(
  client: BillingClient,
  sims: ClientSim[],
  usage: RealtimeUsage | undefined,
): ClientCosts {
  const sub = client.subscription
  const income = sub?.nextInvoice
    ? sub.nextInvoice.amount * (sub.interval === "month" ? 12 : 1)
    : null
  const simCost = simsCost(sims)
  const realtime = realtimeCost(usage?.messages_year ?? 0)
  return {
    income,
    sims: simCost,
    realtime,
    left: income === null ? null : income - simCost - realtime,
  }
}

export interface PlanSeats {
  name: string
  seats: number
  clients: number
}

/** Seats paid for on each Stripe plan, biggest first. */
export function seatsByPlan(clients: BillingClient[]): PlanSeats[] {
  const plans = new Map<string, PlanSeats>()
  for (const client of clients) {
    for (const { name, seats } of client.subscription?.plans ?? []) {
      const plan = plans.get(name) ?? { name, seats: 0, clients: 0 }
      plan.seats += seats
      plan.clients++
      plans.set(name, plan)
    }
  }
  return [...plans.values()].sort(
    (a, b) => b.seats - a.seats || a.name.localeCompare(b.name),
  )
}

/** Every plan starts with "AgSKAN", so it only takes up room. */
export const planLabel = (name: string) => name.replace(/^AgSKAN\s+/i, "")
