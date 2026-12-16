import { describe, expect, it, vi } from "vitest"
import {
  buildReminderProgress,
  manualReminderText,
  textsEnabled,
} from "../../../supabase/functions/_shared/textReminders"
import type { BillingClient } from "$lib/api/adminBillingApi"
import {
  billingProblems,
  clientPayment,
  compareClients,
  expectedPayments,
  matchesFilter,
  methodLabel,
} from "./adminBilling"

const due = "2026-12-01T00:00:00.000Z"
const at = (iso: string) => new Date(iso).getTime()
const states = (p: ReturnType<typeof buildReminderProgress>) =>
  p.steps.map((s) => s.state)

describe("buildReminderProgress", () => {
  it("schedules everything before the due date", () => {
    const p = buildReminderProgress(
      { dueAt: due, createdAt: due },
      [],
      at("2026-11-25T00:00:00Z"),
    )
    expect(states(p)).toEqual(Array(5).fill("upcoming"))
    expect(p.next?.date).toBe(due)
  })

  it("only treats the highest day reached as due, like the cron", () => {
    const p = buildReminderProgress(
      { dueAt: due, createdAt: due },
      [{ day: 0, sentAt: due }],
      at("2026-12-05T00:00:00Z"),
    )
    expect(states(p)).toEqual([
      "sent",
      "skipped",
      "due",
      "upcoming",
      "upcoming",
    ])
  })

  it("finishes after the last reminder", () => {
    const p = buildReminderProgress(
      { dueAt: due, createdAt: due },
      [{ day: 14, sentAt: due }],
      at("2027-01-30T00:00:00Z"),
    )
    expect(p.next).toBeNull()
    expect(p.sentCount).toBe(1)
  })

  it("ignores manual reminders", () => {
    const p = buildReminderProgress(
      { dueAt: due, createdAt: due },
      [{ day: null, sentAt: due }],
      at("2026-12-01T01:00:00Z"),
    )
    expect(p.sentCount).toBe(0)
    expect(p.next).toMatchObject({ day: 0, state: "due" })
  })

  it("waits a day when the invoice has no due date", () => {
    const p = buildReminderProgress(
      { dueAt: null, createdAt: due },
      [],
      at("2026-12-01T12:00:00Z"),
    )
    expect(p.next).toMatchObject({
      day: 0,
      state: "upcoming",
      date: "2026-12-02T00:00:00.000Z",
    })
  })
})

describe("textsEnabled", () => {
  const db = (result: unknown) => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => result }) }),
    }),
  })

  it("is on by default and follows the saved setting", async () => {
    expect(await textsEnabled(db({ data: null, error: null }), "u")).toBe(true)
    expect(
      await textsEnabled(db({ data: { enabled: false }, error: null }), "u"),
    ).toBe(false)
  })

  it("does not text anyone when the setting can't be read", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {})
    expect(
      await textsEnabled(db({ data: null, error: { message: "x" } }), "u"),
    ).toBe(false)
    quiet.mockRestore()
  })
})

it("writes a manual reminder with the Perth due date", () => {
  expect(
    manualReminderText({
      firstName: "Testy",
      number: "ABC-1",
      amountDue: 120000,
      dueAt: "2026-12-19T23:48:00Z",
      daysOverdue: 2,
    }),
  ).toContain("invoice ABC-1 for $1,200.00 was due 20/12/2026")
})

describe("billing list", () => {
  const client = (over: Partial<BillingClient> = {}): BillingClient => ({
    customerId: "c",
    userId: "u",
    name: "A",
    company: null,
    loginEmail: null,
    billingEmail: null,
    phone: null,
    textsEnabled: true,
    appSeats: 3,
    appStatus: "active",
    subscriptionCount: 1,
    payments: [],
    openInvoices: [],
    history: [],
    subscription: {
      id: "s",
      status: "active",
      seats: 3,
      plans: [],
      interval: "year",
      collectionMethod: "send_invoice",
      daysUntilDue: 7,
      cancelAt: null,
      paymentMethod: null,
      nextInvoice: { amount: 1, currency: "aud", issuedAt: due, dueAt: due },
    },
    ...over,
  })

  it("flags unlinked clients and seat mismatches", () => {
    expect(billingProblems(client())).toEqual([])
    expect(billingProblems(client({ appSeats: 1 }))).toEqual([
      "Seats don't match: 3 in Stripe, 1 in AgSKAN",
    ])
    expect(billingProblems(client({ userId: null }))).toEqual([
      "Not linked to an AgSKAN account",
    ])
  })

  it("doesn't count unlinked clients as texts off", () => {
    expect(matchesFilter(client({ textsEnabled: false }), "texts_off")).toBe(
      true,
    )
    expect(
      matchesFilter(client({ userId: null, textsEnabled: false }), "texts_off"),
    ).toBe(false)
  })

  it("names each payment method", () => {
    expect(
      methodLabel({ kind: "card", last4: "4242", expMonth: 8, expYear: 2027 }),
    ).toBe("Card 4242, exp 08/27")
    expect(methodLabel({ kind: "direct_debit", last4: "123" })).toBe(
      "Direct debit 123",
    )
    expect(methodLabel({ kind: "bank_transfer" })).toBe("Bank transfer")
    expect(methodLabel({ kind: "other", name: "link" })).toBe("Stripe Link")
  })

  it("shows how an emailed client last paid, not a card they happen to have saved", () => {
    const paid = (method: any) => ({ method }) as any
    const card = {
      kind: "card",
      last4: "1",
      expMonth: 1,
      expYear: 2020,
    } as const
    const base = client()
    const c = client({
      subscription: { ...base.subscription!, paymentMethod: card },
      payments: [paid({ kind: "credit" }), paid({ kind: "bank_transfer" })],
    })
    expect(clientPayment(c)).toEqual({
      label: "Bank transfer",
      how: "Emailed invoice",
      warning: "",
    })
    expect(clientPayment(client()).label).toBe("Not paid yet")
  })

  it("warns when an automatic card expires before the next payment", () => {
    const auto = (expMonth: number, expYear: number) =>
      clientPayment(
        client({
          subscription: {
            ...client().subscription!,
            collectionMethod: "charge_automatically",
            paymentMethod: { kind: "card", last4: "1", expMonth, expYear },
          },
        }),
        at("2026-10-15T00:00:00Z"),
      ).warning
    expect(auto(9, 2026)).toBe("Card has expired")
    expect(auto(11, 2026)).toBe("Expires before renewal")
    expect(auto(12, 2026)).toBe("")
  })

  it("warns about an expired card on an unpaid one-off charge", () => {
    const c = client({
      subscription: null,
      openInvoices: [{ collectionMethod: "charge_automatically" } as any],
      payments: [
        {
          method: { kind: "card", last4: "1", expMonth: 12, expYear: 2025 },
        } as any,
      ],
    })
    expect(clientPayment(c, at("2026-12-16T00:00:00Z")).warning).toBe(
      "Card has expired",
    )
  })

  it("predicts payments for the next 12 months", () => {
    const sub = client().subscription!
    const bills = (
      interval: string,
      dueAt: string,
      amount: number,
      name = "A",
    ) =>
      client({
        name,
        subscription: {
          ...sub,
          interval,
          nextInvoice: { amount, currency: "aud", issuedAt: dueAt, dueAt },
        },
      })
    const months = expectedPayments(
      [
        bills("year", "2027-03-10T04:00:00Z", 500),
        bills("year", "2027-03-20T04:00:00Z", 70, "Quiet"),
        bills("month", "2027-01-05T04:00:00Z", 1),
        bills("year", "2027-12-15T04:00:00Z", 9999),
        client({ subscription: { ...sub, nextInvoice: null } }),
      ],
      (c) => c.name === "Quiet",
      new Date("2026-12-16T04:00:00Z"),
    )
    expect(months.map((m) => m.key).slice(0, 2)).toEqual(["2026-12", "2027-01"])
    expect(months[0].renewals).toBe(0)
    expect(months[3]).toEqual({
      key: "2027-03",
      renewals: 501,
      atRisk: 70,
      count: 3,
    })
    expect(months.reduce((sum, m) => sum + m.renewals, 0)).toBe(511)
  })

  it("puts clients who owe money first", () => {
    const owes = client({ name: "Z", openInvoices: [{ dueAt: due } as any] })
    expect([client(), owes].sort(compareClients)[0].name).toBe("Z")
  })
})
