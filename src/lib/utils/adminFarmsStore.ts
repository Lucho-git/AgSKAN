// src/lib/utils/adminFarmsStore.ts
// All farm maps and owners, shared by the Cleanup and Activity tabs.
import { writable } from "svelte/store"
import { adminFarmsApi, type FarmOverview } from "$lib/api/adminFarmsApi"

export interface AdminFarmsState {
  loading: boolean
  error: string
  /** Null until it has loaded. */
  overview: FarmOverview | null
}

export function createAdminFarmsStore() {
  const { subscribe, update } = writable<AdminFarmsState>({
    loading: false,
    error: "",
    overview: null,
  })
  let started = false

  async function load() {
    started = true
    update((s) => ({ ...s, loading: true, error: "" }))
    try {
      const overview = await adminFarmsApi.overview()
      update((s) => ({ ...s, overview, loading: false }))
    } catch (err: any) {
      const error = err?.message || "Could not load farms"
      update((s) => ({ ...s, error, loading: false }))
    }
  }

  return {
    subscribe,
    load,
    /** Loads the first time a tab needs it. */
    ensure: () => {
      if (!started) load()
    },
    /** Takes a deleted map off the page without loading everything again. */
    removeMap: (id: string) =>
      update((s) => ({
        ...s,
        overview: s.overview && {
          ...s.overview,
          maps: s.overview.maps.filter((m) => m.id !== id),
        },
      })),
  }
}

export type AdminFarmsStore = ReturnType<typeof createAdminFarmsStore>
