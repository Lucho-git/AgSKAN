// src/lib/api/adminBillingApi.ts
// Client for the admin-billing edge function (Billing tab of the admin dashboard).
import { supabase } from "$lib/supabaseClient"

export interface BillingReminderStep {
  day: number
  date: string
  state: "sent" | "skipped" | "due" | "upcoming"
  sentAt: string | null
}

export type BillingCollectionMethod = "send_invoice" | "charge_automatically"

export interface BillingMethod {
  kind: "card" | "direct_debit" | "bank_transfer" | "credit" | "other"
  last4?: string | null
  expMonth?: number | null
  expYear?: number | null
  /** Stripe's own name for it, when kind is "other". */
  name?: string | null
}

export interface BillingPayment {
  id: string
  number: string | null
  amount: number
  currency: string
  paidAt: string | null
  collectionMethod: BillingCollectionMethod
  method: BillingMethod | null
}

export interface BillingOpenInvoice {
  id: string
  number: string | null
  amountDue: number
  currency: string
  collectionMethod: BillingCollectionMethod
  dueAt: string | null
  createdAt: string
  url: string | null
  progress: {
    steps: BillingReminderStep[]
    sentCount: number
    daysOverdue: number
    next: BillingReminderStep | null
  }
  defaultMessage: string
}

export interface BillingSubscription {
  id: string
  status: string
  seats: number
  /** Seats on each Stripe plan. Nearly always just one plan. */
  plans: { name: string; seats: number }[]
  interval: string | null
  collectionMethod: BillingCollectionMethod
  daysUntilDue: number | null
  cancelAt: string | null
  /** Saved in Stripe for the next automatic charge. */
  paymentMethod: BillingMethod | null
  nextInvoice: {
    amount: number
    currency: string
    issuedAt: string | null
    dueAt: string | null
  } | null
}

export interface BillingClient {
  customerId: string
  userId: string | null
  name: string
  company: string | null
  loginEmail: string | null
  billingEmail: string | null
  phone: string | null
  textsEnabled: boolean
  appSeats: number | null
  appStatus: string | null
  subscriptionCount: number
  subscription: BillingSubscription | null
  /** Latest paid invoices, newest first. Null if Stripe couldn't list them. */
  payments: BillingPayment[] | null
  /** Oldest due first. */
  openInvoices: BillingOpenInvoice[]
  /** Newest first. */
  history: {
    invoiceId: string | null
    day: number | null
    sentAt: string
    source: "auto" | "manual"
  }[]
}

/** One client's usage, from admin_client_activity(). */
export interface BillingActivityRow {
  user_id: string
  joined_at: string | null
  last_sign_in: string | null
  last_used: string | null
  /** Who used it each day. The numbers stand for people within this client. */
  days: Record<string, number[]>
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("admin-billing", {
    body,
  })
  if (error) {
    const detail = await (error as any).context?.json?.().catch(() => null)
    throw new Error(detail?.error || error.message || "Request failed")
  }
  return data as T
}

export const adminBillingApi = {
  async list(): Promise<BillingClient[]> {
    return (await call<{ clients: BillingClient[] }>({ action: "list" }))
      .clients
  },

  async activity(userIds: string[]): Promise<BillingActivityRow[]> {
    const { data, error } = await supabase.rpc("admin_client_activity", {
      p_user_ids: userIds,
    })
    if (error) throw new Error(error.message)
    return data ?? []
  },

  async setTexts(userId: string, enabled: boolean): Promise<void> {
    await call({ action: "set_texts", userId, enabled })
  },

  /** Texts the client. `{link}` in the message becomes a short invoice link. */
  async sendReminder(
    invoiceId: string,
    message: string,
  ): Promise<{ sentAt?: string; logged?: boolean; dryRun?: boolean }> {
    return call({ action: "send_reminder", invoiceId, message })
  },
}
