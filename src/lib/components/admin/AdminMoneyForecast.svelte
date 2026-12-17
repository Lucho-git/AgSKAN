<!-- src/lib/components/admin/AdminMoneyForecast.svelte -->
<!-- Money left over the next 12 months: the starting amount, plus the client
     payments expected, less SIMs and the expenses added here. -->
<script lang="ts">
  import { toast } from "svelte-sonner"
  import AdminBalanceChart from "$lib/components/admin/AdminBalanceChart.svelte"
  import { adminMoneyApi, type MoneyExpense } from "$lib/api/adminMoneyApi"
  import { formatMoney } from "$lib/utils/adminBilling"
  import type { AdminBillingStore } from "$lib/utils/adminBillingStore"
  import { formatDate } from "$lib/utils/adminFormat"
  import {
    compareExpenses,
    expenseMonth,
    moneyForecast,
    parseMoney,
    type MoneyMonth,
  } from "$lib/utils/adminMoney"

  export let store: AdminBillingStore
  export let months: MoneyMonth[]
  export let monthTitle: (key: string, short?: boolean) => string

  const field = "input input-sm w-full border-base-300 bg-base-100 px-2 text-xs"
  const select =
    "select select-sm w-full border-base-300 bg-base-100 pl-2 text-xs"
  const button =
    "btn btn-xs border-base-300 bg-base-100 hover:bg-base-200 disabled:bg-base-200"
  const link =
    "rounded px-1 font-medium transition-colors hover:bg-base-content/10"

  let startText: string | null = null
  /** "new", an expense's id, or null when the form is closed. */
  let editing: string | null = null
  let removing: string | null = null
  let saving = false
  let error = ""
  let form = { label: "", amount: "", repeats: "monthly", month: "" }

  $: plan = $store.money
  $: starting = plan?.start.starting_cents ?? 0
  $: expenses = [...(plan?.expenses ?? [])].sort(compareExpenses)
  $: points = moneyForecast(starting, months, expenses)
  $: end = points[points.length - 1]
  $: lowest = points.reduce((a, b) => (b.balance < a.balance ? b : a))
  $: firstBelow = points.find((p) => p.balance < 0)
  // Keeps an older expense's own month in the list while it's being edited.
  $: monthOptions = [
    ...new Set([form.month, ...months.map((m) => m.key)].filter(Boolean)),
  ].sort()

  function compact(cents: number): string {
    const dollars = Math.abs(cents) / 100
    const text =
      dollars >= 1000 ? `${+(dollars / 1000).toFixed(1)}k` : `${dollars}`
    return `${cents < 0 ? "-" : ""}$${text}`
  }

  function when(e: MoneyExpense): string {
    const month = expenseMonth(e)
    if (e.repeats === "once") return `Once, ${monthTitle(month)}`
    return month > months[0].key
      ? `Every month from ${monthTitle(month)}`
      : "Every month"
  }

  const plainDollars = (cents: number) =>
    (cents / 100).toFixed(cents % 100 ? 2 : 0)

  function open(expense: MoneyExpense | null) {
    error = ""
    removing = null
    startText = null
    editing = expense?.id ?? "new"
    form = expense
      ? {
          label: expense.label,
          amount: plainDollars(expense.amount_cents),
          repeats: expense.repeats,
          month: expenseMonth(expense),
        }
      : { label: "", amount: "", repeats: "monthly", month: months[0].key }
  }

  async function run(work: () => Promise<void>, failed: string) {
    if (saving) return
    saving = true
    error = ""
    try {
      await work()
    } catch (err: any) {
      error = err?.message || failed
    } finally {
      saving = false
    }
  }

  function saveStart() {
    const cents = parseMoney(startText ?? "")
    if (cents === null) {
      error = "Enter an amount, like 21000"
      return
    }
    run(async () => {
      store.setMoneyStart(await adminMoneyApi.setStart(cents))
      startText = null
      toast.success("Starting amount saved")
    }, "Could not save the starting amount")
  }

  function saveExpense() {
    const id = editing
    const cents = parseMoney(form.amount)
    const label = form.label.trim()
    if (!id) return
    if (!label) {
      error = "Give it a label"
      return
    }
    if (!cents || cents < 0) {
      error = "Enter an amount above zero"
      return
    }
    const details = {
      label,
      amount_cents: cents,
      repeats: form.repeats as MoneyExpense["repeats"],
      month: `${form.month}-01`,
    }
    run(async () => {
      store.putExpense(
        id === "new"
          ? await adminMoneyApi.addExpense(details)
          : await adminMoneyApi.updateExpense(id, details),
      )
      editing = null
      toast.success(id === "new" ? "Expense added" : "Expense saved")
    }, "Could not save the expense")
  }

  function remove(expense: MoneyExpense) {
    run(async () => {
      await adminMoneyApi.removeExpense(expense.id)
      store.dropExpense(expense.id)
      removing = null
      if (editing === expense.id) editing = null
      toast.success("Expense deleted")
    }, "Could not delete the expense")
  }

  const focus = (node: HTMLInputElement) => {
    node.focus()
    node.select()
  }
</script>

<section class="space-y-3 rounded-xl border border-base-300 bg-base-100 p-3">
  <div class="flex flex-wrap items-baseline justify-between gap-x-4">
    <h2 class="text-sm font-semibold text-contrast-content">
      Money in the bank, next 12 months
    </h2>
    {#if plan}
      <p class="text-sm text-contrast-content/60">
        {#if firstBelow}
          <span class="font-semibold text-error"
            >Below zero in {monthTitle(firstBelow.key)}</span
          >, lowest {formatMoney(lowest.balance)}
        {:else}
          <span class="font-semibold text-contrast-content"
            >{formatMoney(end.balance)}</span
          >
          at the end of {monthTitle(end.key)}
        {/if}
      </p>
    {/if}
  </div>

  {#if !plan}
    {#if $store.moneyError}
      <p class="text-xs text-error">
        Couldn't load this. Refresh to try again.
      </p>
    {:else}
      <p class="text-xs text-contrast-content/60" role="status">Loading…</p>
    {/if}
  {:else}
    <AdminBalanceChart
      {starting}
      {points}
      {compact}
      {monthTitle}
      format={formatMoney}
    />

    <div class="text-xs">
      {#if startText === null}
        <p
          class="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-base-300 py-1.5"
        >
          <span class="font-semibold tabular-nums text-contrast-content"
            >{formatMoney(starting)}</span
          >
          <span class="text-contrast-content">Starting amount</span>
          <span class="text-contrast-content/60"
            >Set {formatDate(plan.start.updated_at)}</span
          >
          <button
            type="button"
            class="{link} ml-auto text-contrast-content/80"
            aria-label="Edit starting amount"
            on:click={() => {
              error = ""
              editing = null
              startText = plainDollars(starting)
            }}>Edit</button
          >
        </p>
      {:else}
        <form
          class="flex flex-wrap items-end gap-2 border-t border-base-300 py-2"
          on:submit|preventDefault={saveStart}
        >
          <label class="w-36">
            <span class="mb-1 block text-contrast-content/70"
              >Starting amount, $</span
            >
            <input
              class={field}
              autocomplete="off"
              bind:value={startText}
              use:focus
            />
          </label>
          <button type="submit" class={button} disabled={saving}
            >{saving ? "Saving..." : "Save"}</button
          >
          <button
            type="button"
            class="btn btn-ghost btn-xs"
            disabled={saving}
            on:click={() => {
              error = ""
              startText = null
            }}>Cancel</button
          >
        </form>
      {/if}

      <ul class="divide-y divide-base-300 border-t border-base-300">
        {#each expenses as expense (expense.id)}
          {@const past =
            expense.repeats === "once" && expenseMonth(expense) < months[0].key}
          <li class="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5">
            <span class="font-semibold tabular-nums text-contrast-content"
              >{formatMoney(-expense.amount_cents)}</span
            >
            <span class="min-w-0 break-words text-contrast-content"
              >{expense.label}</span
            >
            <span class="text-contrast-content/60"
              >{when(expense)}{past ? ", already past" : ""}</span
            >
            <span
              class="ml-auto flex items-center gap-1 text-contrast-content/80"
            >
              {#if removing === expense.id}
                Delete it?
                <button
                  type="button"
                  class="{link} text-error"
                  disabled={saving}
                  on:click={() => remove(expense)}>Delete</button
                >
                <button
                  type="button"
                  class={link}
                  disabled={saving}
                  on:click={() => (removing = null)}>Keep</button
                >
              {:else}
                <button
                  type="button"
                  class={link}
                  aria-label="Edit {expense.label}"
                  on:click={() => open(expense)}>Edit</button
                >
                <button
                  type="button"
                  class={link}
                  aria-label="Delete {expense.label}"
                  on:click={() => (removing = expense.id)}>Delete</button
                >
              {/if}
            </span>
          </li>
        {/each}
      </ul>

      {#if editing}
        {#key editing}
          <form
            class="mt-2 rounded-lg border border-base-300 p-2.5"
            on:submit|preventDefault={saveExpense}
          >
            <div
              class="grid grid-cols-2 gap-2 sm:grid-cols-4 [&_span]:mb-1 [&_span]:block [&_span]:text-contrast-content/70"
            >
              <label>
                <span>Label</span>
                <input
                  class={field}
                  maxlength="80"
                  autocomplete="off"
                  bind:value={form.label}
                  use:focus
                />
              </label>
              <label>
                <span>Amount, $</span>
                <input
                  class={field}
                  inputmode="decimal"
                  autocomplete="off"
                  bind:value={form.amount}
                />
              </label>
              <label>
                <span>How often</span>
                <select class={select} bind:value={form.repeats}>
                  <option value="monthly">Every month</option>
                  <option value="once">Just once</option>
                </select>
              </label>
              <label>
                <span>{form.repeats === "once" ? "Month" : "Starting in"}</span>
                <select class={select} bind:value={form.month}>
                  {#each monthOptions as key (key)}
                    <option value={key}>{monthTitle(key)}</option>
                  {/each}
                </select>
              </label>
            </div>
            <div class="mt-2 flex gap-2">
              <button type="submit" class={button} disabled={saving}
                >{saving
                  ? "Saving..."
                  : editing === "new"
                    ? "Add expense"
                    : "Save"}</button
              >
              <button
                type="button"
                class="btn btn-ghost btn-xs"
                disabled={saving}
                on:click={() => {
                  error = ""
                  editing = null
                }}>Cancel</button
              >
            </div>
          </form>
        {/key}
      {:else}
        <button type="button" class="{button} mt-1" on:click={() => open(null)}
          >Add an expense</button
        >
      {/if}
      {#if error}
        <p class="mt-2 text-error" role="alert">{error}</p>
      {/if}
    </div>

    <p class="text-xs text-contrast-content/60">
      <slot />
    </p>
  {/if}
</section>
