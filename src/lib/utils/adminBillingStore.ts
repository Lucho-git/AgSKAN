// src/lib/utils/adminBillingStore.ts
// Paying clients and their activity, shared by the Billing and Activity tabs so
// switching between them doesn't ask Stripe again. Lives as long as the page.
import { writable } from "svelte/store"
import { adminBillingApi, type BillingClient } from "$lib/api/adminBillingApi"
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
}

export function createAdminBillingStore() {
  const { subscribe, update } = writable<AdminBillingState>({
    loading: false,
    loaded: false,
    error: "",
    clients: [],
    activity: null,
    activityError: "",
  })
  const patch = (values: Partial<AdminBillingState>) =>
    update((state) => ({ ...state, ...values }))
  let started = false

  async function load() {
    started = true
    patch({ loading: true, error: "", activityError: "" })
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
      patch({ loading: false })
    }
  }

  return {
    subscribe,
    load,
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
