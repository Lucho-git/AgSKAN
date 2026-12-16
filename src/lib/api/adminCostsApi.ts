// src/lib/api/adminCostsApi.ts
// What each client costs us, for the Billing tab of the admin dashboard: the
// Telstra SIMs we supply, and an estimate of their Supabase Realtime use.
import { supabase } from "$lib/supabaseClient"

export type SimPlan = "prepaid" | "monthly"

export interface ClientSim {
  id: string
  user_id: string
  /** Digits only. */
  telstra_number: string
  sim_number: string | null
  /** Set when the tablet came from us. */
  tablet_id: string | null
  plan: SimPlan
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

const COLUMNS =
  "id, user_id, telstra_number, sim_number, tablet_id, plan, renews_on"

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

  async removeSim(id: string): Promise<void> {
    const { error } = await supabase.from("client_sims").delete().eq("id", id)
    check(error)
  },

  async realtimeUsage(): Promise<RealtimeUsage[]> {
    const { data, error } = await supabase.rpc("admin_realtime_usage")
    check(error)
    return data ?? []
  },
}
