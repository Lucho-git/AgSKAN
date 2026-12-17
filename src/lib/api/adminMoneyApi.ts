// src/lib/api/adminMoneyApi.ts
// The money forecast on the Billing tab of the admin dashboard: the amount it
// starts from and the expenses added by hand, shared by every admin.
import { supabase } from "$lib/supabaseClient"

export interface MoneyExpense {
  id: string
  label: string
  amount_cents: number
  repeats: "monthly" | "once"
  /** "2027-03-01", the month it's paid, or starts when it repeats. */
  month: string
}

export type ExpenseDetails = Omit<MoneyExpense, "id">

export interface MoneyStart {
  starting_cents: number
  updated_at: string
}

export interface MoneyPlan {
  start: MoneyStart
  expenses: MoneyExpense[]
}

const START = "starting_cents, updated_at"
const EXPENSE = "id, label, amount_cents, repeats, month"

function unwrap<T>(result: {
  data: unknown
  error: { message: string } | null
}): T {
  if (result.error) throw new Error(result.error.message)
  return result.data as T
}

export const adminMoneyApi = {
  async load(): Promise<MoneyPlan> {
    const [start, expenses] = await Promise.all([
      supabase.from("money_forecast_settings").select(START).single(),
      supabase.from("money_forecast_expenses").select(EXPENSE),
    ])
    return { start: unwrap(start), expenses: unwrap(expenses) }
  },

  async setStart(cents: number): Promise<MoneyStart> {
    return unwrap(
      await supabase
        .from("money_forecast_settings")
        .update({ starting_cents: cents, updated_at: new Date().toISOString() })
        .eq("id", true)
        .select(START)
        .single(),
    )
  },

  async addExpense(details: ExpenseDetails): Promise<MoneyExpense> {
    return unwrap(
      await supabase
        .from("money_forecast_expenses")
        .insert(details)
        .select(EXPENSE)
        .single(),
    )
  },

  async updateExpense(
    id: string,
    details: ExpenseDetails,
  ): Promise<MoneyExpense> {
    return unwrap(
      await supabase
        .from("money_forecast_expenses")
        .update(details)
        .eq("id", id)
        .select(EXPENSE)
        .single(),
    )
  },

  async removeExpense(id: string): Promise<void> {
    unwrap(await supabase.from("money_forecast_expenses").delete().eq("id", id))
  },
}
