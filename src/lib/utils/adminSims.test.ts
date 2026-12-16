import { describe, expect, it } from "vitest"
import type { ClientSim } from "$lib/api/adminCostsApi"
import type { FarmOverview } from "$lib/api/adminFarmsApi"
import { compareSims, matchesSim, simFarms } from "./adminSims"

const overview = {
  accounts: [
    {
      id: "u2",
      name: "Sam Example ",
      company: " Zebra Farms",
      email: "s@x.com",
    },
    { id: "u1", name: null, company: null, email: "pat@x.com" },
    { id: "u3", name: "No Map", company: "Elsewhere", email: null },
  ],
  maps: [
    { ownerId: "u2", name: "Home block" },
    { ownerId: "u2", name: "River block" },
    { ownerId: "u1", name: "Acacia" },
  ],
  shared: [],
} as unknown as FarmOverview

const sim = (over: Partial<ClientSim> = {}) =>
  ({
    telstra_number: "0400000001",
    sim_number: "12345",
    tablet_id: "BPM02",
    tablet_login: null,
    vehicle: "Header 1",
    ...over,
  }) as ClientSim

describe("SIMs section", () => {
  const farms = simFarms(overview)

  it("lists map owners by farm, using the map name if there's no company", () => {
    expect(farms.map((f) => [f.id, f.farm, f.owner])).toEqual([
      ["u1", "Acacia", "pat@x.com"],
      ["u2", "Zebra Farms", "Sam Example"],
    ])
  })

  it("finds a SIM by number, tablet, vehicle, owner or any of their maps", () => {
    for (const q of ["", "0400 000", "12345", "bpm02", "river", "sam header"])
      expect(matchesSim(sim(), farms[1], q), q).toBe(true)
    expect(matchesSim(sim(), farms[1], "acacia")).toBe(false)
    expect(matchesSim(sim(), undefined, "sam")).toBe(false)
  })

  it("sorts by tablet, with SIMs on their own last", () => {
    const sorted = [
      sim({ tablet_id: null }),
      sim({ tablet_id: "BPM10" }),
      sim({ tablet_id: "BPM9" }),
    ].sort(compareSims)
    expect(sorted.map((s) => s.tablet_id)).toEqual(["BPM9", "BPM10", null])
  })
})
