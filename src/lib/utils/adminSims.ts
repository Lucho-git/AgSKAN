// src/lib/utils/adminSims.ts
// Farms and searching for the SIMs section of the admin Billing tab.
import type { ClientSim } from "$lib/api/adminCostsApi"
import type { FarmOverview } from "$lib/api/adminFarmsApi"

export interface SimFarm {
  /** The owner's account, which is what a SIM is attached to. */
  id: string
  farm: string
  owner: string
  /** Everything it can be found by, in lower case. */
  search: string
}

/** Everyone who owns a farm map, by farm name. */
export function simFarms(overview: FarmOverview): SimFarm[] {
  const maps = new Map<string, string[]>()
  for (const map of overview.maps)
    maps.set(map.ownerId, [
      ...(maps.get(map.ownerId) ?? []),
      map.name?.trim() ?? "",
    ])
  return overview.accounts
    .filter((a) => maps.has(a.id))
    .map((a) => {
      const names = (maps.get(a.id) ?? []).filter(Boolean)
      const owner = a.name?.trim() || a.email || "No name"
      return {
        id: a.id,
        farm: a.company?.trim() || names[0] || owner,
        owner,
        search: [owner, a.company, a.email, ...names]
          .filter(Boolean)
          .join(" ")
          .toLowerCase(),
      }
    })
    .sort((a, b) => a.farm.localeCompare(b.farm))
}

/** Every word has to match somewhere. */
export function matchesWords(text: string, query: string): boolean {
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}

export function matchesSim(
  sim: ClientSim,
  farm: SimFarm | undefined,
  query: string,
): boolean {
  const digits = query.replace(/\s/g, "")
  if (digits && sim.telstra_number.includes(digits)) return true
  const text = [
    sim.sim_number,
    sim.tablet_id,
    sim.tablet_login,
    sim.vehicle,
    farm?.search,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
  return matchesWords(text, query.trim())
}

/** By tablet, then the SIMs without one. */
export function compareSims(a: ClientSim, b: ClientSim): number {
  if (!a.tablet_id !== !b.tablet_id) return a.tablet_id ? -1 : 1
  return (
    (a.tablet_id ?? "").localeCompare(b.tablet_id ?? "", undefined, {
      numeric: true,
    }) || a.telstra_number.localeCompare(b.telstra_number)
  )
}
