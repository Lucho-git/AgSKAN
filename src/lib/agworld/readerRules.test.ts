// The rules the crew's Agworld reader (supabase/functions/agworld-read)
// goes by: what it will fetch, and what it takes out. Made-up ids throughout.
import { describe, expect, it } from "vitest"
import {
  allowedPath,
  hostFor,
  stripCosts,
} from "../../../supabase/functions/agworld-read/rules"

const GROWER = "CPY-XX-01TESTGROWER"
const root = `/api/v3/growers/${GROWER}`

describe("what the crew's reader will fetch", () => {
  it("reads this farm's jobs, as a list or one at a time", () => {
    expect(allowedPath(GROWER, `${root}/plans`)).toBe(`${root}/plans`)
    expect(allowedPath(GROWER, `${root}/work-orders/WOR-XX-01ABC`)).toBe(
      `${root}/work-orders/WOR-XX-01ABC`,
    )
    expect(allowedPath(GROWER, `${root}/activity-fields/AFL-XX-01ABC`)).toBe(
      `${root}/activity-fields/AFL-XX-01ABC`,
    )
  })

  it("keeps the query the app's client writes", () => {
    const path = `${root}/plans?page%5Bsize%5D=100&page%5Bnumber%5D=1&stats%5Btotal%5D=count&sort=-due_at&filter%5Bstatus%5D=todo`
    expect(allowedPath(GROWER, path)).toBe(path)
    const dated = `${root}/actuals?filter%5Bparent_id%5D=PLN-XX-01ABC&filter%5Bdue_at%5D=2026-01-01T00%3A00%3A00.000Z`
    expect(allowedPath(GROWER, dated)).toBe(dated)
  })

  it("refuses another farm's grower", () => {
    expect(allowedPath(GROWER, "/api/v3/growers/CPY-XX-OTHER/plans")).toBeNull()
    expect(allowedPath(GROWER, "/api/v3/growers")).toBeNull()
    expect(allowedPath(GROWER, `/api/v3/growers/${GROWER}`)).toBeNull()
  })

  it("refuses anything that is not a job or part of one", () => {
    expect(allowedPath(GROWER, `${root}/farms`)).toBeNull()
    expect(allowedPath(GROWER, `${root}/fields`)).toBeNull()
    expect(allowedPath(GROWER, "/api/v3/users/me")).toBeNull()
    expect(allowedPath(GROWER, "/api/v3/webhooks/subscriptions")).toBeNull()
    expect(allowedPath(GROWER, "/api/stock_item_events")).toBeNull()
  })

  it("refuses a path that tries to climb out", () => {
    expect(allowedPath(GROWER, `${root}/plans/../../users/me`)).toBeNull()
    expect(allowedPath(GROWER, `${root}/plans/..`)).toBeNull()
    expect(allowedPath(GROWER, `${root}/plans/a/b`)).toBeNull()
    expect(allowedPath(GROWER, `${root}/plans/%2e%2e`)).toBeNull()
    expect(allowedPath(GROWER, `${root}/../${GROWER}/plans`)).toBeNull()
    expect(allowedPath(GROWER, `https://example.com${root}/plans`)).toBeNull()
    expect(allowedPath(GROWER, `${root}/plans?a=1#frag`)).toBeNull()
    expect(allowedPath(GROWER, `${root}/plans?a=1\r\nHost: x`)).toBeNull()
    expect(allowedPath(GROWER, `${root}/plans?a=/../x`)).toBeNull()
  })

  it("refuses what is not a path at all", () => {
    expect(allowedPath(GROWER, null)).toBeNull()
    expect(allowedPath(GROWER, 12)).toBeNull()
    expect(allowedPath(GROWER, "")).toBeNull()
    expect(allowedPath("", "/api/v3/growers//plans")).toBeNull()
    expect(allowedPath("a/b", "/api/v3/growers/a/b/plans")).toBeNull()
  })
})

describe("where an account's region is read from", () => {
  it("knows the three regions and no other", () => {
    expect(hostFor("au")).toBe("https://au.agworld.com")
    expect(hostFor("us")).toBe("https://us.agworld.com")
    expect(hostFor("nz")).toBe("https://nz.agworld.co")
    expect(hostFor("evil.example.com/")).toBeNull()
    expect(hostFor(undefined)).toBeNull()
  })
})

describe("what the reader takes out", () => {
  it("drops every cost and price, however deep", () => {
    const answer = {
      data: [
        {
          id: "PLN-XX-01ABC",
          attributes: {
            name: "Knockdown",
            total_cost: "1200.00",
            total_cost_per_area: "10.00",
            chemical_cost: "900",
            area: "120",
          },
        },
      ],
      included: [
        {
          id: "APA-XX-01ABC",
          attributes: {
            product_name: "Something 540",
            rate: "1.2",
            unit_cost: "8.5",
            unit_price: "9",
            nested: { purchasePrice: 4, amount: 2 },
          },
        },
      ],
      meta: { stats: { total: { count: 1 } } },
    }
    expect(stripCosts(answer)).toEqual({
      data: [
        {
          id: "PLN-XX-01ABC",
          attributes: { name: "Knockdown", area: "120" },
        },
      ],
      included: [
        {
          id: "APA-XX-01ABC",
          attributes: {
            product_name: "Something 540",
            rate: "1.2",
            nested: { amount: 2 },
          },
        },
      ],
      meta: { stats: { total: { count: 1 } } },
    })
  })

  it("leaves everything else as it was", () => {
    expect(stripCosts(null)).toBeNull()
    expect(stripCosts("text")).toBe("text")
    expect(stripCosts([1, { a: 2 }])).toEqual([1, { a: 2 }])
  })
})
