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
  adminMoneyApi,
  type MoneyExpense,
  type MoneyPlan,
  type MoneyStart,
} from "$lib/api/adminMoneyApi"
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
  /** For the money forecast. Null until it has loaded. */
  money: MoneyPlan | null
  moneyError: string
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
    money: null,
    moneyError: "",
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

  async function loadMoney() {
    try {
      patch({ money: await adminMoneyApi.load() })
    } catch (err: any) {
      patch({ moneyError: err?.message || "Could not load the forecast" })
    }
  }

  async function load() {
    started = true
    patch({
      loading: true,
      error: "",
      activityError: "",
      costsError: "",
      moneyError: "",
    })
    const costs = Promise.all([loadCosts(), loadMoney()])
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

  const changeMoney = (change: (money: MoneyPlan) => MoneyPlan) =>
    update((state) => ({ ...state, money: state.money && change(state.money) }))

  return {
    subscribe,
    load,
    setMoneyStart: (start: MoneyStart) =>
      changeMoney((money) => ({ ...money, start })),
    /** Adds an expense, or replaces the one with the same id. */
    putExpense: (expense: MoneyExpense) =>
      changeMoney((money) => ({
        ...money,
        expenses: [
          ...money.expenses.filter((e) => e.id !== expense.id),
          expense,
        ],
      })),
    dropExpense: (id: string) =>
      changeMoney((money) => ({
        ...money,
        expenses: money.expenses.filter((e) => e.id !== id),
      })),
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
