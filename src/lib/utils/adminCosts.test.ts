import { describe, expect, it } from "vitest"
import type { BillingClient } from "$lib/api/adminBillingApi"
import type { ClientSim } from "$lib/api/adminCostsApi"
import { matchesFilter, matchesSearch } from "./adminBilling"
import {
  cleanTelstraNumber,
  clientCosts,
  formatTelstraNumber,
  planLabel,
  realtimeCost,
  seatsByPlan,
  simMonths,
  simPlanCounts,
  simRenewal,
  simsCost,
  simsCostLabel,
  simsSummary,
} from "./adminCosts"

const now = new Date(2026, 11, 16, 9).getTime()

const sim = (over: Partial<ClientSim> = {}): ClientSim => ({
  id: "s1",
  user_id: "u1",
  telstra_number: "0400000001",
  sim_number: "12345",
  tablet_id: "TAB01",
  tablet_login: "farm01@example.com",
  vehicle: "Header 1",
  plan: "prepaid",
  active_since: null,
  renews_on: "2027-05-13",
  ...over,
})

const client = (
  plans: { name: string; seats: number }[] | null,
  interval = "year",
  amount: number | null = 120_000,
) =>
  ({
    name: "Example Farmer",
    openInvoices: [],
    subscription: plans && {
      plans,
      interval,
      nextInvoice: amount === null ? null : { amount, currency: "aud" },
    },
  }) as unknown as BillingClient

describe("SIM costs", () => {
  it("charges $200 a year prepaid and $20 a month for the rest", () => {
    const sims = [sim(), sim({ plan: "monthly" }), sim({ plan: null })]
    expect(simsCost(sims)).toBe(680_00)
    expect(simsCostLabel(sims)).toBe("$680.00 a year")
    expect(simsCost([])).toBe(0)
  })

  it("puts prepaid renewals in the month they're paid", () => {
    const months = simMonths(
      [
        sim({ plan: "monthly" }),
        sim({ renews_on: "2027-05-13" }),
        sim({ renews_on: "2027-05-31" }),
        sim({ renews_on: "2026-11-30" }), // missed, so still to pay
        sim({ renews_on: "2027-11-01" }),
        sim({ renews_on: "2027-12-01" }), // past the end
        sim({ renews_on: null }),
      ],
      new Date(now),
    )
    expect(months.map((m) => m.renewals)).toEqual([
      1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1,
    ])
    expect(months[0].cost).toBe(220_00)
    expect(months[1].cost).toBe(20_00)
    expect(months[5].cost).toBe(420_00)
  })

  it("counts the SIMs on each plan", () => {
    expect(
      simPlanCounts([
        sim(),
        sim({ renews_on: null }),
        sim({ plan: "monthly", renews_on: null }),
        sim({ plan: null }),
      ]),
    ).toEqual({ prepaid: 2, monthly: 2, undated: 1 })
  })

  it("counts tablets only where there is one", () => {
    expect(simsSummary([])).toBe("")
    expect(simsSummary([sim({ tablet_id: null })])).toBe("1 SIM")
    expect(simsSummary([sim(), sim({ tablet_id: null })])).toBe(
      "2 SIMs, 1 tablet",
    )
  })

  it("flags prepaid renewals that are close or missed", () => {
    expect(simRenewal(sim(), now)).toBe("ok")
    expect(simRenewal(sim({ renews_on: "2027-01-15" }), now)).toBe("soon")
    expect(simRenewal(sim({ renews_on: "2026-12-16" }), now)).toBe("soon")
    expect(simRenewal(sim({ renews_on: "2026-12-15" }), now)).toBe("overdue")
    expect(simRenewal(sim({ renews_on: null }), now)).toBe("ok")
    expect(simRenewal(sim({ plan: null }), now)).toBe("ok")
    expect(
      simRenewal(sim({ plan: "monthly", renews_on: "2026-12-01" }), now),
    ).toBe("ok")
  })

  it("tidies Telstra numbers", () => {
    expect(cleanTelstraNumber("0400 000 001")).toBe("0400000001")
    expect(cleanTelstraNumber("+61 400 000 001")).toBe("0400000001")
    expect(cleanTelstraNumber("0400")).toBe("")
    expect(formatTelstraNumber("0400000001")).toBe("0400 000 001")
  })
})

describe("client costs", () => {
  const usage = {
    user_id: "u1",
    messages_year: 4_000_000,
    messages_30_days: 4_000_000,
    measured_since: "2026-12-16",
  }

  it("prices live data at US$2.50 a million messages", () => {
    expect(realtimeCost(1_000_000)).toBeCloseTo(375)
  })

  it("takes SIMs and live data off a year of income", () => {
    expect(
      clientCosts(client([{ name: "A", seats: 1 }]), [sim()], usage),
    ).toEqual({ income: 120_000, sims: 20_000, realtime: 1500, left: 98_500 })
  })

  it("turns monthly plans into a year, and copes with no renewal", () => {
    expect(clientCosts(client([], "month", 10_000), [], undefined).income).toBe(
      120_000,
    )
    const none = clientCosts(client([], "year", null), [sim()], undefined)
    expect(none.income).toBeNull()
    expect(none.left).toBeNull()
  })
})

describe("seats by plan", () => {
  it("adds up seats and clients on each plan", () => {
    expect(
      seatsByPlan([
        client([{ name: "AgSKAN Team Pro", seats: 8 }]),
        client([{ name: "AgSKAN Pro Annual (Standard)", seats: 9 }]),
        client([{ name: "AgSKAN Team Pro", seats: 3 }]),
        client(null),
      ]),
    ).toEqual([
      { name: "AgSKAN Team Pro", seats: 11, clients: 2 },
      { name: "AgSKAN Pro Annual (Standard)", seats: 9, clients: 1 },
    ])
    expect(planLabel("AgSKAN Team Pro")).toBe("Team Pro")
  })
})

describe("finding clients by SIM", () => {
  it("matches the Telstra number, SIM number and tablet ID", () => {
    const c = client([])
    expect(matchesSearch(c, "0400 000", [sim()])).toBe(true)
    expect(matchesSearch(c, "tab01", [sim()])).toBe(true)
    expect(matchesSearch(c, "12345", [sim()])).toBe(true)
    expect(matchesSearch(c, "99999", [sim()])).toBe(false)
    expect(matchesFilter(c, "sims", [sim()])).toBe(true)
    expect(matchesFilter(c, "sims")).toBe(false)
  })
})
