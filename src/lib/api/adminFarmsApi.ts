// src/lib/api/adminFarmsApi.ts
// Every farm map and who owns it, for the admin Cleanup and Activity tabs.
import { supabase } from "$lib/supabaseClient"

export interface FarmAccount {
  id: string
  name: string | null
  company: string | null
  email: string | null
  phone: string | null
  /** For matching accounts: last 9 digits, and the name in lower case. */
  phoneKey: string | null
  nameKey: string | null
  joined: string | null
  lastSignIn: string | null
  lastUsed: string | null
  currentMapId: string | null
  /** One of our own or a test account. */
  staff: boolean
  paid: boolean
}

export interface FarmMap {
  id: string
  name: string | null
  ownerId: string
  createdAt: string
  paddocks: number
  hectares: number
  markers: number
  trails: number
  records: number
  overlays: number
  /** Accounts on this map now. */
  members: number
  /** How many people used it on each day it was used. */
  days: Record<string, number>
}

export interface FarmOverview {
  accounts: FarmAccount[]
  maps: FarmMap[]
  /** [map, map, paddocks on both] */
  shared: [string, string, number][]
}

export const adminFarmsApi = {
  async overview(): Promise<FarmOverview> {
    const { data, error } = await supabase.rpc("admin_farm_overview")
    if (error) throw new Error(error.message)
    return data as FarmOverview
  },

  /** The database refuses if the map has data, people on it, or a new name. */
  async deleteEmptyMap(map: FarmMap): Promise<void> {
    const { error } = await supabase.rpc("admin_delete_empty_map", {
      p_map_id: map.id,
      p_map_name: map.name,
    })
    if (error) throw new Error(error.message)
  },
}
