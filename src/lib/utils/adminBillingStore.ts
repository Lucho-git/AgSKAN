// src/lib/utils/adminBillingStore.ts
// Paying clients and their activity, shared by the Billing and Activity tabs so
// switching between them doesn't ask Stripe again. Lives as long as the page.
import { writable } from "svelte/store"
import { adminBillingApi, type BillingClient } from "$lib/api/adminBillingApi"
import {
  adminCostsApi,
  type ClientSim,
  type RealtimeUsage,
} from "$lib/api/adminCostsApi"
import {
  summariseActivity,
  type ClientActivity,
} from "$lib/utils/adminActivity"

export interface AdminBillingState {
  loading: boolean
  loaded: boolean
  error: string
  clients: BillingClient[]
  /** By user id. Null until it has loaded. */
  activity: Map<string, ClientActivity> | null
  activityError: string
  /** By user id, with free SIMs under "". Null until they have loaded. */
  sims: Map<string, ClientSim[]> | null
  realtime: Map<string, RealtimeUsage> | null
  costsError: string
}

function groupSims(sims: ClientSim[]): Map<string, ClientSim[]> {
  const byUser = new Map<string, ClientSim[]>()
  for (const sim of sims) {
    const key = sim.user_id ?? ""
    byUser.set(key, [...(byUser.get(key) ?? []), sim])
  }
  return byUser
}

export function createAdminBillingStore() {
  const { subscribe, update } = writable<AdminBillingState>({
    loading: false,
    loaded: false,
    error: "",
    clients: [],
    activity: null,
    activityError: "",
    sims: null,
    realtime: null,
    costsError: "",
  })
  const patch = (values: Partial<AdminBillingState>) =>
    update((state) => ({ ...state, ...values }))
  let started = false

  async function loadCosts() {
    try {
      const [sims, usage] = await Promise.all([
        adminCostsApi.sims(),
        adminCostsApi.realtimeUsage(),
      ])
      patch({
        sims: groupSims(sims),
        realtime: new Map(usage.map((u) => [u.user_id, u])),
      })
    } catch (err: any) {
      patch({ costsError: err?.message || "Could not load SIMs and costs" })
    }
  }

  async function load() {
    started = true
    patch({ loading: true, error: "", activityError: "", costsError: "" })
    const costs = loadCosts()
    try {
      const clients = await adminBillingApi.list()
      patch({ clients, loaded: true })
      try {
        const ids = clients
          .filter((c) => c.subscription && c.userId)
          .map((c) => c.userId as string)
        const rows = await adminBillingApi.activity(ids)
        patch({
          activity: new Map(rows.map((r) => [r.user_id, summariseActivity(r)])),
        })
      } catch (err: any) {
        patch({ activityError: err?.message || "Could not load activity" })
      }
    } catch (err: any) {
      patch({ error: err?.message || "Could not load billing" })
    } finally {
      await costs
      patch({ loading: false })
    }
  }

  const changeSims = (change: (sims: ClientSim[]) => ClientSim[]) =>
    update((state) => ({
      ...state,
      sims: groupSims(change([...(state.sims?.values() ?? [])].flat())),
    }))

  return {
    subscribe,
    load,
    /** Adds a SIM, or replaces the one with the same id. */
    putSim: (sim: ClientSim) =>
      changeSims((sims) =>
        sims.some((s) => s.id === sim.id)
          ? sims.map((s) => (s.id === sim.id ? sim : s))
          : [...sims, sim],
      ),
    dropSim: (id: string) =>
      changeSims((sims) => sims.filter((s) => s.id !== id)),
    /** Loads the first time a tab needs it. */
    ensure: () => {
      if (!started) load()
    },
    setTexts: (userId: string, enabled: boolean) =>
      update((state) => ({
        ...state,
        clients: state.clients.map((c) =>
          c.userId === userId ? { ...c, textsEnabled: enabled } : c,
        ),
      })),
  }
}

export type AdminBillingStore = ReturnType<typeof createAdminBillingStore>
