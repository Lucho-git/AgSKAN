// src/lib/api/adminCostsApi.ts
// What each client costs us, for the Billing tab of the admin dashboard: the
// Telstra SIMs we supply, and an estimate of their Supabase Realtime use.
import { supabase } from "$lib/supabaseClient"

export type SimPlan = "prepaid" | "monthly"

export interface ClientSim {
  id: string
  /** The farm's owner, or null while the SIM is free. */
  user_id: string | null
  /** Digits only. */
  telstra_number: string
  sim_number: string | null
  /** Set when the tablet came from us. */
  tablet_id: string | null
  /** Email the tablet signs in with. */
  tablet_login: string | null
  vehicle: string | null
  /** Null until we know which one it's on. */
  plan: SimPlan | null
  /** "2026-05-13" */
  active_since: string | null
  /** "2027-05-13" */
  renews_on: string | null
}

export type SimDetails = Omit<ClientSim, "id" | "user_id">

/** From admin_realtime_usage(). Clients with no use yet have no row. */
export interface RealtimeUsage {
  user_id: string
  messages_year: number
  messages_30_days: number
  measured_since: string
}

/** One map on one day, from admin_realtime_usage_detail(). */
export interface UsageDay {
  map_id: string
  map_name: string | null
  /** "2026-12-16", UTC */
  day: string
  messages: number
  /** Part of messages. The rest is vehicle positions. */
  trail_messages: number
  /** Everyone who used the map that day, not just paid seats. */
  people: number | null
}

const COLUMNS =
  "id, user_id, telstra_number, sim_number, tablet_id, tablet_login, vehicle, plan, active_since, renews_on"

function check(error: { code?: string; message: string } | null) {
  if (!error) return
  if (error.code === "23505")
    throw new Error("That Telstra number is already saved for a client")
  throw new Error(error.message)
}

export const adminCostsApi = {
  async sims(): Promise<ClientSim[]> {
    const { data, error } = await supabase
      .from("client_sims")
      .select(COLUMNS)
      .order("tablet_id")
      .order("telstra_number")
    check(error)
    return (data ?? []) as ClientSim[]
  },

  async addSim(userId: string, details: SimDetails): Promise<ClientSim> {
    const { data, error } = await supabase
      .from("client_sims")
      .insert({ ...details, user_id: userId })
      .select(COLUMNS)
      .single()
    check(error)
    return data as ClientSim
  },

  async updateSim(id: string, details: SimDetails): Promise<ClientSim> {
    const { data, error } = await supabase
      .from("client_sims")
      .update(details)
      .eq("id", id)
      .select(COLUMNS)
      .single()
    check(error)
    return data as ClientSim
  },

  /** Puts a SIM with a farm, or frees it. */
  async moveSim(
    id: string,
    changes: Pick<
      ClientSim,
      "user_id" | "tablet_id" | "tablet_login" | "vehicle"
    >,
  ): Promise<ClientSim> {
    const { data, error } = await supabase
      .from("client_sims")
      .update(changes)
      .eq("id", id)
      .select(COLUMNS)
      .single()
    check(error)
    return data as ClientSim
  },

  async removeSim(id: string): Promise<void> {
    const { error } = await supabase.from("client_sims").delete().eq("id", id)
    check(error)
  },

  async realtimeUsage(): Promise<RealtimeUsage[]> {
    const { data, error } = await supabase.rpc("admin_realtime_usage")
    check(error)
    return data ?? []
  },

  /** Oldest day first. */
  async realtimeUsageDetail(userId: string): Promise<UsageDay[]> {
    const { data, error } = await supabase.rpc("admin_realtime_usage_detail", {
      p_user_id: userId,
    })
    check(error)
    return (data as UsageDay[] | null) ?? []
  },
}
