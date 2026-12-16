// src/lib/utils/adminBilling.ts
// Display rules for the admin Billing tab.
import type {
  BillingClient,
  BillingCollectionMethod,
  BillingMethod,
  BillingReminderStep,
  BillingSubscription,
} from "$lib/api/adminBillingApi"
import type { ClientSim } from "$lib/api/adminCostsApi"

export type BillingFilter =
  | "all"
  | "owing"
  | "overdue"
  | "texts_off"
  | "problems"
  | "sims"

export function formatMoney(cents: number, currency = "aud"): string {
  return (cents / 100).toLocaleString("en-AU", {
    style: "currency",
    currency: currency.toUpperCase(),
    currencyDisplay: "narrowSymbol",
  })
}

export function owingTotal(client: BillingClient): number {
  return client.openInvoices.reduce((sum, i) => sum + i.amountDue, 0)
}

/** A full day past due counts as overdue, matching the first overdue reminder. */
export function isOverdue(client: BillingClient): boolean {
  return client.openInvoices.some((i) => i.dueAt && i.progress.daysOverdue >= 1)
}

/** Things that stop a paying client getting what they paid for. */
export function billingProblems(client: BillingClient): string[] {
  const problems: string[] = []
  const sub = client.subscription
  if (!client.userId) {
    problems.push("Not linked to an AgSKAN account")
  } else if (
    sub &&
    ["active", "trialing"].includes(sub.status) &&
    client.appSeats !== sub.seats
  ) {
    problems.push(
      `Seats don't match: ${sub.seats} in Stripe, ${client.appSeats ?? 0} in AgSKAN`,
    )
  }
  if (client.subscriptionCount > 1) {
    problems.push(`${client.subscriptionCount} subscriptions in Stripe`)
  }
  return problems
}

export function matchesFilter(
  client: BillingClient,
  filter: BillingFilter,
  sims: ClientSim[] = [],
): boolean {
  if (filter === "owing") return client.openInvoices.length > 0
  if (filter === "overdue") return isOverdue(client)
  if (filter === "texts_off") return !!client.userId && !client.textsEnabled
  if (filter === "problems") return billingProblems(client).length > 0
  if (filter === "sims") return sims.length > 0
  return true
}

export function matchesSearch(
  client: BillingClient,
  query: string,
  sims: ClientSim[] = [],
): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const digits = q.replace(/\s/g, "")
  if (sims.some((s) => s.telstra_number.includes(digits))) return true
  return [
    client.name,
    client.company,
    client.loginEmail,
    client.billingEmail,
    ...client.openInvoices.map((i) => i.number),
    ...sims.flatMap((s) => [
      s.sim_number,
      s.tablet_id,
      s.tablet_login,
      s.vehicle,
    ]),
  ].some((v) => (v || "").toLowerCase().includes(q))
}

/** Oldest debt first, then whoever is billed next. */
export function compareClients(a: BillingClient, b: BillingClient): number {
  const key = (c: BillingClient): [number, number] => {
    const open = c.openInvoices[0]
    if (open) return [0, new Date(open.dueAt ?? open.createdAt).getTime()]
    const next = c.subscription?.nextInvoice?.dueAt
    return next ? [1, new Date(next).getTime()] : [2, 0]
  }
  const [aGroup, aTime] = key(a)
  const [bGroup, bTime] = key(b)
  return aGroup - bGroup || aTime - bTime || a.name.localeCompare(b.name)
}

export function paymentSettingsLabel(sub: BillingSubscription): string {
  const interval =
    sub.interval === "year"
      ? "Yearly"
      : sub.interval === "month"
        ? "Monthly"
        : null
  const method =
    sub.collectionMethod === "send_invoice"
      ? `Emailed invoice, ${sub.daysUntilDue ?? 0} days to pay`
      : collectionLabel(sub.collectionMethod)
  return [interval, method].filter(Boolean).join(" · ")
}

export function collectionLabel(method: BillingCollectionMethod): string {
  return method === "send_invoice" ? "Emailed invoice" : "Charged automatically"
}

export function methodLabel(method: BillingMethod | null): string {
  if (!method) return "Unknown"
  const ending = method.last4 ? ` ${method.last4}` : ""
  if (method.kind === "card") {
    const expiry =
      method.expMonth && method.expYear
        ? `, exp ${String(method.expMonth).padStart(2, "0")}/${String(method.expYear).slice(-2)}`
        : ""
    return `Card${ending}${expiry}`
  }
  if (method.kind === "direct_debit") return `Direct debit${ending}`
  if (method.kind === "bank_transfer") return "Bank transfer"
  if (method.kind === "credit") return "Account credit"
  if (method.name === "link") return "Stripe Link"
  return method.name ? method.name.replaceAll("_", " ") : "Other"
}

/** Cards work until the end of their expiry month. */
export function cardExpiredBy(
  method: BillingMethod | null,
  when: string | number,
): boolean {
  if (method?.kind !== "card" || !method.expMonth || !method.expYear)
    return false
  return (
    new Date(when).getTime() >= Date.UTC(method.expYear, method.expMonth, 1)
  )
}

/**
 * How a client pays: the saved method if Stripe charges them, otherwise how they
 * paid their last invoice.
 */
export function clientPayment(
  client: BillingClient,
  now: number = Date.now(),
): { label: string; how: string; warning: string } {
  const sub = client.subscription
  const collection =
    sub?.collectionMethod ?? client.openInvoices[0]?.collectionMethod
  const how = collection ? collectionLabel(collection) : ""
  if (sub?.collectionMethod === "charge_automatically") {
    const method = sub.paymentMethod
    if (!method)
      return { label: "No card saved", how, warning: "Nothing to charge" }
    const expired = cardExpiredBy(method, now)
      ? "Card has expired"
      : sub.nextInvoice?.dueAt && cardExpiredBy(method, sub.nextInvoice.dueAt)
        ? "Expires before renewal"
        : ""
    return { label: methodLabel(method), how, warning: expired }
  }
  if (!client.payments) return { label: "Couldn't load", how, warning: "" }
  const last = client.payments.find(
    (p) => p.method && p.method.kind !== "credit",
  )
  if (!last) return { label: "Not paid yet", how, warning: "" }
  const expired =
    collection === "charge_automatically" && cardExpiredBy(last.method, now)
  return {
    label: methodLabel(last.method),
    how,
    warning: expired ? "Card has expired" : "",
  }
}

// Written out in full so Tailwind keeps the classes.
export const STEP_DOT: Record<BillingReminderStep["state"], string> = {
  sent: "bg-success",
  skipped: "bg-base-content/25",
  due: "bg-warning",
  upcoming: "border border-base-content/40",
}
export const STEP_STATE: Record<BillingReminderStep["state"], string> = {
  sent: "Sent",
  skipped: "Not sent",
  due: "Due now",
  upcoming: "Scheduled",
}

export interface ExpectedMonth {
  key: string
  renewals: number
  atRisk: number
  count: number
}

/**
 * Renewals Stripe will bill in each of the next 12 months, this month included.
 * Monthly plans repeat. Unpaid invoices and ending subscriptions aren't counted.
 */
export function expectedPayments(
  clients: BillingClient[],
  isAtRisk: (client: BillingClient) => boolean,
  now: Date = new Date(),
): ExpectedMonth[] {
  const monthNo = (d: Date) => d.getFullYear() * 12 + d.getMonth()
  const first = monthNo(now)
  const months: ExpectedMonth[] = Array.from({ length: 12 }, (_, i) => ({
    key: `${Math.floor((first + i) / 12)}-${String(((first + i) % 12) + 1).padStart(2, "0")}`,
    renewals: 0,
    atRisk: 0,
    count: 0,
  }))
  for (const client of clients) {
    const sub = client.subscription
    if (!sub?.nextInvoice?.dueAt) continue
    const end = sub.cancelAt ? new Date(sub.cancelAt).getTime() : Infinity
    const due = new Date(sub.nextInvoice.dueAt)
    const every = sub.interval === "month" ? 1 : 12
    for (
      let i = Math.max(0, monthNo(due) - first), n = 0;
      i < 12;
      i += every, n++
    ) {
      const date = new Date(due.getFullYear(), due.getMonth() + n * every, 1)
      if (n > 0 && date.getTime() >= end) break
      months[i][isAtRisk(client) ? "atRisk" : "renewals"] +=
        sub.nextInvoice.amount
      months[i].count++
    }
  }
  return months
}

export function stepLabel(day: number): string {
  if (day === 0) return "Due date"
  return `${day} day${day === 1 ? "" : "s"} overdue`
}

/** Where the automatic reminders are up to. */
export function reminderSummary(
  progress: { sentCount: number; next: BillingReminderStep | null },
  textsEnabled: boolean,
  formatDate: (iso: string) => string,
): { sent: string; next: string } {
  const sent =
    progress.sentCount === 0 ? "None sent" : `${progress.sentCount} sent`
  if (!textsEnabled) return { sent, next: "Texts off" }
  if (!progress.next) return { sent, next: "Finished" }
  if (progress.next.state === "due") return { sent, next: "Next one due now" }
  return { sent, next: `Next ${formatDate(progress.next.date)}` }
}
