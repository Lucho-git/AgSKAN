import { describe, expect, it } from "vitest"
import type { FarmAccount, FarmMap } from "$lib/api/adminFarmsApi"
import {
  canDeleteMap,
  farmGroups,
  farmers,
  mapContents,
  mapState,
  mappedHardlyUsed,
  monthHistory,
  stoppedUsing,
} from "./adminFarms"

const now = Date.parse("2026-12-16T03:00:00Z")
const account = (id: string, over: Partial<FarmAccount> = {}): FarmAccount => ({
  id,
  name: id,
  company: null,
  email: null,
  phone: null,
  phoneKey: null,
  nameKey: null,
  joined: "2025-01-01T00:00:00Z",
  lastSignIn: null,
  lastUsed: null,
  currentMapId: null,
  staff: false,
  paid: false,
  ...over,
})
const map = (
  id: string,
  ownerId: string,
  over: Partial<FarmMap> = {},
): FarmMap => ({
  id,
  name: id,
  ownerId,
  createdAt: "2025-01-01T00:00:00Z",
  paddocks: 0,
  hectares: 0,
  markers: 0,
  trails: 0,
  records: 0,
  overlays: 0,
  members: 0,
  days: {},
  ...over,
})
/** `count` days of use ending on `last`. */
const used = (last: string, count: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      new Date(Date.parse(last) - i * 86400000).toISOString().slice(0, 10),
      1,
    ]),
  )

describe("farmGroups", () => {
  it("leaves out farmers with one map and one account", () => {
    const accounts = [account("a"), account("b")]
    const maps = [map("m1", "a"), map("m2", "b")]
    expect(farmGroups({ accounts, maps, shared: [] })).toEqual([])
  })

  it("links one owner's maps, and accounts with the same phone or name", () => {
    const accounts = [
      account("a", { phoneKey: "400000001" }),
      account("b", { phoneKey: "400000001", nameKey: "jo smith", paid: true }),
      account("c", { nameKey: "jo smith" }),
    ]
    const maps = [map("m1", "a"), map("m2", "a"), map("m3", "c")]
    const [group, ...rest] = farmGroups({ accounts, maps, shared: [] })
    expect(rest).toEqual([])
    expect(group.maps).toHaveLength(3)
    expect(group.links).toEqual(["owner", "phone", "name"])
    expect(group).toMatchObject({ name: "b", paid: true })
  })

  it("links maps only when most of the smaller one's paddocks match", () => {
    const accounts = [account("a"), account("b"), account("c")]
    const maps = [
      map("m1", "a", { paddocks: 100 }),
      map("m2", "b", { paddocks: 10 }),
      map("m3", "c", { paddocks: 10 }),
    ]
    const groups = farmGroups({
      accounts,
      maps,
      shared: [
        ["m1", "m2", 9],
        ["m1", "m3", 4],
      ],
    })
    expect(groups).toHaveLength(1)
    expect(groups[0].maps.map((m) => m.id)).toEqual(["m1", "m2"])
    expect(groups[0].links).toEqual(["paddocks"])
  })

  it("links an owner who is now on another farmer's map", () => {
    const accounts = [account("a", { currentMapId: "m2" }), account("b")]
    const maps = [map("m1", "a"), map("m2", "b")]
    const groups = farmGroups({ accounts, maps, shared: [] })
    expect(groups.map((g) => g.links)).toEqual([["member"]])
  })

  it("never joins our own accounts to a client", () => {
    const accounts = [
      account("a", { phoneKey: "1", currentMapId: "m2" }),
      account("us", { phoneKey: "1", staff: true, currentMapId: "m1" }),
    ]
    const maps = [
      map("m1", "a", { paddocks: 5 }),
      map("m2", "us", { paddocks: 5 }),
    ]
    expect(farmGroups({ accounts, maps, shared: [["m1", "m2", 5]] })).toEqual(
      [],
    )
  })
})

describe("mapState and mapContents", () => {
  it("tells used, quiet, old and empty maps apart", () => {
    const state = (over: Partial<FarmMap>) => mapState(map("m", "a", over), now)
    expect(state({ days: used("2026-12-01", 1) })).toBe("active")
    expect(state({ trails: 1, days: used("2026-08-01", 1) })).toBe("quiet")
    expect(state({ trails: 1, days: used("2026-05-01", 1) })).toBe("old")
    expect(state({ records: 1 })).toBe("old")
    expect(state({})).toBe("empty")
  })
  it("only offers to delete empty maps that nobody is on", () => {
    const can = (over: Partial<FarmMap>) =>
      canDeleteMap(map("m", "a", over), now)
    expect(can({})).toBe(true)
    expect(can({ days: used("2026-06-10", 1) })).toBe(true)
    expect(can({ members: 1 })).toBe(false)
    expect(can({ markers: 1 })).toBe(false)
    expect(can({ overlays: 1 })).toBe(false)
    expect(can({ days: used("2026-12-10", 1) })).toBe(false)
  })
  it("lists what is on the map", () => {
    expect(mapContents(map("m", "a", { paddocks: 1, trails: 1200 }))).toBe(
      "1 paddock, 1,200 trails",
    )
    expect(mapContents(map("m", "a"))).toBe("Nothing on it")
  })
})

describe("win-back lists", () => {
  it("counts use on all of a farmer's accounts", () => {
    const accounts = [
      account("paid", { phoneKey: "1", paid: true }),
      account("free", { phoneKey: "1" }),
    ]
    const maps = [
      map("m1", "paid", { days: used("2026-12-10", 5) }),
      map("m2", "free", { days: used("2026-08-01", 40) }),
    ]
    const all = farmers({ accounts, maps, shared: [] })
    expect(all).toHaveLength(1)
    expect(all[0]).toMatchObject({
      paid: true,
      daysUsed: 45,
      lastUsed: "2026-12-10",
    })
    expect(stoppedUsing(all, now)).toEqual([])
  })

  it("finds farmers who used it a lot and stopped", () => {
    const accounts = ["stopped", "little", "current"].map((id) => account(id))
    const maps = [
      map("m1", "stopped", { days: used("2026-09-01", 30) }),
      map("m2", "little", { days: used("2026-09-01", 3) }),
      map("m3", "current", { days: used("2026-12-10", 30) }),
    ]
    const all = farmers({ accounts, maps, shared: [] })
    expect(stoppedUsing(all, now).map((f) => f.name)).toEqual(["stopped"])
  })

  it("finds big farms that were mapped but hardly used", () => {
    const accounts = [
      account("big"),
      account("small"),
      account("new", { joined: "2026-12-01T00:00:00Z" }),
      account("us", { staff: true }),
    ]
    const size = { paddocks: 40, hectares: 6000 }
    const maps = [
      map("m1", "big", size),
      map("m2", "big", { paddocks: 40, hectares: 5900 }),
      map("m3", "small", { paddocks: 2, hectares: 80 }),
      map("m4", "new", size),
      map("m5", "us", size),
    ]
    const all = farmers({ accounts, maps, shared: [["m1", "m2", 40]] })
    const found = mappedHardlyUsed(all, now)
    expect(found.map((f) => f.name)).toEqual(["big"])
    // The second map is a copy of the first, so it isn't counted twice.
    expect(found[0]).toMatchObject(size)
  })
})

describe("monthHistory", () => {
  it("runs from the first logged month to this one", () => {
    const months = monthHistory(used("2026-12-02", 3), now)
    expect(months[0]).toEqual({ key: "2024-05", days: 0 })
    expect(months.slice(-2)).toEqual([
      { key: "2026-11", days: 1 },
      { key: "2026-12", days: 2 },
    ])
  })
})
