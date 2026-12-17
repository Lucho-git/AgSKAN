<!-- src/lib/components/admin/AdminBillingTab.svelte -->
<script lang="ts">
  // Billing tab of the admin dashboard: what each paying client has in Stripe,
  // what they owe, and their text reminders.
  import { onMount } from "svelte"
  import Icon from "@iconify/svelte"
  import { toast } from "svelte-sonner"
  import AdminBillingDetail from "$lib/components/admin/AdminBillingDetail.svelte"
  import AdminColumnChart from "$lib/components/admin/AdminColumnChart.svelte"
  import AdminMoneyForecast from "$lib/components/admin/AdminMoneyForecast.svelte"
  import AdminStatBadge from "$lib/components/admin/AdminStatBadge.svelte"
  import BillingReminderModal from "$lib/components/admin/BillingReminderModal.svelte"
  import RealtimeUsageModal from "$lib/components/admin/RealtimeUsageModal.svelte"
  import {
    adminBillingApi,
    type BillingClient,
    type BillingOpenInvoice,
  } from "$lib/api/adminBillingApi"
  import {
    STEP_DOT,
    STEP_STATE,
    billingProblems,
    clientPayment,
    compareClients,
    expectedPayments,
    formatMoney,
    matchesFilter,
    matchesSearch,
    owingTotal,
    reminderSummary,
    stepLabel,
    type BillingFilter,
  } from "$lib/utils/adminBilling"
  import type { AdminBillingStore } from "$lib/utils/adminBillingStore"
  import {
    planLabel,
    seatsByPlan,
    simMonths,
    simPlanCounts,
    simsSummary,
  } from "$lib/utils/adminCosts"
  import { formatDate } from "$lib/utils/adminFormat"

  export let store: AdminBillingStore
  export let onShowActivity: () => void

  let searchQuery = ""
  let filter: BillingFilter = "all"
  let openId: string | null = null
  let savingId: string | null = null
  let reminder: { client: BillingClient; invoice: BillingOpenInvoice } | null =
    null

  const statCard = "rounded-xl border border-base-300 bg-base-100 p-3"
  const statLabel = "text-xs font-medium text-contrast-content/60"
  const statValue =
    "mt-1.5 text-xl font-semibold leading-none tabular-nums text-contrast-content sm:text-2xl sm:leading-none"
  const th =
    "whitespace-nowrap border-r border-base-300 px-2 py-1.5 font-medium lg:px-3"
  const td = "border-r border-base-300 px-2 py-1.5 lg:px-3"

  // Same breakpoint as the Clients tab: a table, or stacked rows on phones.
  let w = 1280
  $: isMobile = w < 640

  type Tone = "info" | "error" | "warning" | "muted"
  // Active is the normal case, so only the exceptions get a badge.
  const STATUS: Record<string, { label: string; tone: Tone }> = {
    trialing: { label: "Trial", tone: "info" },
    past_due: { label: "Past due", tone: "error" },
    unpaid: { label: "Unpaid", tone: "error" },
    incomplete: { label: "Incomplete", tone: "warning" },
    paused: { label: "Paused", tone: "muted" },
  }

  function statusBadge(
    client: BillingClient,
  ): { label: string; tone: Tone } | null {
    const status = client.subscription?.status
    if (!status) return { label: "No subscription", tone: "muted" }
    if (status === "active") return null
    return STATUS[status] ?? { label: status, tone: "muted" }
  }

  /** What they owe now, or else the next renewal. */
  function nextPayment(client: BillingClient) {
    const open = client.openInvoices[0]
    if (open) {
      const late = !!open.dueAt && open.progress.daysOverdue >= 1
      const count = client.openInvoices.length
      return {
        amount: `${formatMoney(owingTotal(client), open.currency)}${count > 1 ? ` · ${count} invoices` : ""}`,
        when: open.dueAt
          ? `${late ? "Was due" : "Due"} ${formatDate(open.dueAt)}`
          : "Unpaid",
        late,
      }
    }
    const sub = client.subscription
    if (sub?.nextInvoice) {
      return {
        amount: formatMoney(sub.nextInvoice.amount, sub.nextInvoice.currency),
        when: `Due ${formatDate(sub.nextInvoice.dueAt)}`,
        late: false,
      }
    }
    return {
      amount: "—",
      when: sub?.cancelAt ? `Ends ${formatDate(sub.cancelAt)}` : "",
      late: false,
    }
  }

  function toggleRow(client: BillingClient) {
    openId = openId === client.customerId ? null : client.customerId
  }

  async function toggleTexts(client: BillingClient) {
    if (!client.userId || savingId) return
    const enabled = !client.textsEnabled
    savingId = client.customerId
    try {
      await adminBillingApi.setTexts(client.userId, enabled)
      store.setTexts(client.userId, enabled)
      toast.success(`Texts ${enabled ? "on" : "off"} for ${client.name}`)
    } catch (err: any) {
      toast.error(err?.message || "Could not change the setting")
    } finally {
      savingId = null
    }
  }

  let usageClient: BillingClient | null = null

  function onReminderSent(result: { logged?: boolean; dryRun?: boolean }) {
    const name = reminder?.client.name
    reminder = null
    if (result.dryRun) {
      toast.info("Test mode: no text was sent")
      return
    }
    if (result.logged === false) {
      toast.warning(
        `Text sent to ${name}, but it couldn't be added to the history`,
      )
    } else {
      toast.success(`Reminder sent to ${name}`)
    }
    store.load()
  }

  $: simsOf = (client: BillingClient) =>
    (client.userId && $store.sims?.get(client.userId)) || []

  $: ({ clients, loaded, error: errorMessage } = $store)
  $: if (loaded && errorMessage) toast.error(errorMessage)

  $: visible = clients
    .filter(
      (c) =>
        matchesFilter(c, filter, simsOf(c)) &&
        matchesSearch(c, searchQuery, simsOf(c)),
    )
    .sort(compareClients)

  $: count = (key: BillingFilter) =>
    clients.filter((c) => matchesFilter(c, key, simsOf(c))).length
  $: overdueCount = count("overdue")
  $: subscribedCount = clients.filter((c) => c.subscription).length
  $: seatTotal = clients.reduce(
    (sum, c) => sum + (c.subscription?.seats ?? 0),
    0,
  )
  $: plans = seatsByPlan(clients)
  $: owingAmount = clients.reduce((sum, c) => sum + owingTotal(c), 0)

  $: filters = [
    { key: "all", label: "All", count: clients.length },
    { key: "owing", label: "Owing", count: count("owing") },
    { key: "overdue", label: "Overdue", count: overdueCount },
    { key: "texts_off", label: "Texts off", count: count("texts_off") },
    { key: "problems", label: "Needs fixing", count: count("problems") },
    { key: "sims", label: "With SIMs", count: count("sims") },
  ] as { key: BillingFilter; label: string; count: number }[]

  const plural = (n: number, word: string) =>
    `${n} ${word}${n === 1 ? "" : "s"}`

  function compactMoney(cents: number): string {
    if (cents < 100_000) return `$${Math.round(cents / 100)}`
    return `$${(cents / 100_000).toFixed(cents < 1_000_000 ? 1 : 0)}k`
  }
  function monthTitle(key: string, short = false): string {
    return new Date(`${key}-01T00:00:00`).toLocaleDateString(
      "en-AU",
      short ? { month: "short" } : { month: "long", year: "numeric" },
    )
  }

  $: riskOf = (c: BillingClient) =>
    c.subscription && c.userId
      ? $store.activity?.get(c.userId)?.risk
      : undefined
  $: isAtRisk = (c: BillingClient) => riskOf(c) === "inactive"
  $: inactive = clients.filter(isAtRisk)
  $: inactiveCount = inactive.length
  $: lowCount = clients.filter((c) => riskOf(c) === "low").length
  $: expected = expectedPayments(clients, isAtRisk)
  $: expectedTotal = expected.reduce((sum, m) => sum + m.renewals + m.atRisk, 0)
  $: riskTotal = inactive.reduce(
    (sum, c) => sum + (c.subscription?.nextInvoice?.amount ?? 0),
    0,
  )
  $: paymentSeries = [
    { name: "Renewals", class: "bg-primary" },
    ...($store.activity
      ? [{ name: "Not used in 6 months", class: "bg-amber-600" }]
      : []),
  ]
  // Free SIMs too, as we pay for those ourselves.
  $: allSims = [...($store.sims?.values() ?? [])].flat()
  $: simPlans = simPlanCounts(allSims)
  $: simCosts = simMonths(allSims)
  $: simTotal = simCosts.reduce((sum, m) => sum + m.cost, 0)
  $: paymentColumns = expected.map((m, i) => ({
    label: monthTitle(m.key, true),
    title: monthTitle(m.key),
    values: $store.activity ? [m.renewals, m.atRisk] : [m.renewals],
    cap: m.count ? compactMoney(m.renewals + m.atRisk) : "",
    cost: simCosts[i].cost,
    note: [
      plural(m.count, "payment"),
      simCosts[i].renewals ? plural(simCosts[i].renewals, "SIM renewal") : "",
    ]
      .filter(Boolean)
      .join(", "),
  }))

  $: moneyMonths = expected.map((m, i) => ({
    key: m.key,
    income: m.renewals + m.atRisk,
    sims: simCosts[i].cost,
  }))

  onMount(() => store.ensure())
</script>

<svelte:window bind:innerWidth={w} />

{#if !loaded && !errorMessage}
  <div class="flex items-center justify-center gap-3 py-20" role="status">
    <span class="loading loading-spinner text-contrast-content/50"></span>
    <p class="text-sm text-contrast-content/60">Loading billing from Stripe…</p>
  </div>
{:else if !loaded}
  <div class="rounded-xl border border-error/20 bg-error/5 p-8 text-center">
    <p class="font-medium text-error">{errorMessage}</p>
    <button class="btn btn-outline btn-sm mt-4" on:click={store.load}
      >Try again</button
    >
  </div>
{:else}
  <section
    class="grid grid-flow-row-dense grid-cols-2 gap-2.5 lg:grid-cols-[1fr_1.6fr_1fr_1fr]"
    aria-label="Billing summary"
  >
    <article class={statCard}>
      <p class={statLabel}>Subscriptions</p>
      <p class={statValue}>{subscribedCount}</p>
    </article>
    <article class="{statCard} col-span-2 lg:col-span-1">
      <p class={statLabel}>Seats paid for</p>
      <p class={statValue}>{seatTotal}</p>
      <dl class="mt-2 space-y-0.5 text-xs">
        {#each plans as plan (plan.name)}
          <div class="flex justify-between gap-3">
            <dt class="min-w-0 truncate text-contrast-content/60">
              {planLabel(plan.name)}
            </dt>
            <dd class="whitespace-nowrap tabular-nums text-contrast-content">
              <span class="font-semibold">{plan.seats}</span>
              <span class="text-contrast-content/60"
                >· {plan.clients}
                {plan.clients === 1 ? "client" : "clients"}</span
              >
            </dd>
          </div>
        {/each}
      </dl>
    </article>
    <article class={statCard}>
      <p class={statLabel}>Owing now</p>
      <p class={statValue}>{formatMoney(owingAmount)}</p>
    </article>
    <article class={statCard}>
      <p class={statLabel}>Clients overdue</p>
      <p class="{statValue} {overdueCount ? 'text-error' : ''}">
        {overdueCount}
      </p>
    </article>
  </section>

  <section class="{statCard} space-y-3">
    <div class="flex flex-wrap items-baseline justify-between gap-x-4">
      <h2 class="text-sm font-semibold text-contrast-content">
        Expected payments{allSims.length ? " and SIM costs" : ""}, next 12
        months
      </h2>
      <p class="text-sm text-contrast-content">
        {#if allSims.length}
          <span class="text-contrast-content/60"
            >{formatMoney(expectedTotal)} less {formatMoney(simTotal)} for SIMs leaves</span
          >
          <span class="font-semibold"
            >{formatMoney(expectedTotal - simTotal)}</span
          >
        {:else}
          <span class="font-semibold">{formatMoney(expectedTotal)}</span>
          <span class="text-contrast-content/60">in total</span>
        {/if}
      </p>
    </div>
    <AdminColumnChart
      label="Expected payments each month{allSims.length
        ? ', less SIM costs'
        : ''}"
      series={paymentSeries}
      costs={allSims.length
        ? { name: "SIM cards", class: "bg-violet-600" }
        : null}
      columns={paymentColumns}
      format={formatMoney}
      axis={false}
      height={130}
    />
    <p class="text-xs text-contrast-content/60">
      From the next invoice on each Stripe subscription. The {formatMoney(
        owingAmount,
      )} already owing isn't included.
      {#if allSims.length}
        {plural(simPlans.monthly, "SIM")} at $20 a month, and {simPlans.prepaid}
        prepaid at $200 each in the month they renew.
        {#if simPlans.undated}
          {simPlans.undated} of those {simPlans.undated === 1 ? "has" : "have"} no
          renewal date, so {simPlans.undated === 1 ? "it isn't" : "they aren't"}
          counted.
        {/if}
      {:else if $store.costsError}
        Couldn't load the SIMs, so their cost isn't taken off.
      {/if}
    </p>
  </section>

  <AdminMoneyForecast {store} months={moneyMonths} {monthTitle}>
    Starts today, then adds the payments and takes off the SIM costs above. The {formatMoney(
      owingAmount,
    )} already owing isn't included.
    {#if $store.costsError && !allSims.length}
      Couldn't load the SIMs, so their cost isn't taken off.
    {/if}
  </AdminMoneyForecast>

  {#if $store.activity}
    <section
      class="{statCard} flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
    >
      <p class="text-sm text-contrast-content">
        {#if inactiveCount || lowCount}
          <span class="font-semibold"
            >{inactiveCount}
            {inactiveCount === 1 ? "client hasn't" : "clients haven't"} used AgSKAN
            in 6 months</span
          >
          and may not renew. Their next renewals are worth {formatMoney(
            riskTotal,
          )}.
          {#if lowCount}
            Another {lowCount} hardly {lowCount === 1 ? "uses" : "use"} it.
          {/if}
        {:else}
          Every paying client is using AgSKAN.
        {/if}
      </p>
      <button
        type="button"
        class="btn btn-sm border-base-300 bg-base-100 hover:bg-base-200"
        on:click={onShowActivity}>See who to call</button
      >
    </section>
  {/if}

  <section class="rounded-xl border border-base-300 bg-base-100">
    <div
      class="flex flex-col gap-2 px-3 py-2.5 lg:flex-row lg:items-center lg:gap-3"
    >
      <div class="relative flex-1">
        <Icon
          icon="solar:magnifer-bold-duotone"
          width="15"
          height="15"
          class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-contrast-content/35"
        />
        <input
          type="search"
          placeholder="Search name, email, invoice, SIM or tablet"
          aria-label="Search billing"
          class="input input-sm w-full border-base-300 bg-base-100 pl-9 text-sm placeholder:text-contrast-content/50"
          bind:value={searchQuery}
        />
      </div>
      <div
        class="flex flex-wrap gap-1"
        role="group"
        aria-label="Filter clients"
      >
        {#each filters as f (f.key)}
          <button
            type="button"
            aria-pressed={filter === f.key}
            class="rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors {filter ===
            f.key
              ? 'bg-base-content text-base-100'
              : 'text-contrast-content/70 hover:bg-base-200'}"
            on:click={() => (filter = f.key)}
          >
            {f.label} <span class="tabular-nums opacity-70">{f.count}</span>
          </button>
        {/each}
      </div>
    </div>
  </section>

  {#if visible.length === 0}
    <div
      class="rounded-xl border border-base-300 bg-base-200/20 p-10 text-center"
    >
      <p class="text-sm text-contrast-content/60">
        {clients.length ? "No clients match." : "No clients to show."}
      </p>
      {#if clients.length}
        <button
          class="btn btn-outline btn-xs mt-3"
          on:click={() => {
            filter = "all"
            searchQuery = ""
          }}>Show all</button
        >
      {/if}
    </div>
  {:else if isMobile}
    <div
      class="divide-y divide-base-300 overflow-hidden rounded-lg border border-base-300 bg-base-100 text-xs"
    >
      {#each visible as client (client.customerId)}
        {@const isOpen = openId === client.customerId}
        {@const badge = statusBadge(client)}
        {@const next = nextPayment(client)}
        {@const payment = clientPayment(client)}
        {@const open = client.openInvoices[0]}
        {@const summary =
          open &&
          reminderSummary(open.progress, client.textsEnabled, formatDate)}
        <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
        <div
          class="cursor-pointer py-2 pl-1 pr-3 transition-colors hover:bg-base-content/5 {next.late
            ? 'bg-error/5'
            : ''}"
          on:click={() => toggleRow(client)}
        >
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="grid h-6 w-6 flex-shrink-0 place-items-center rounded"
              aria-expanded={isOpen}
              aria-label="Billing details for {client.name}"
              on:click|stopPropagation={() => toggleRow(client)}
            >
              <Icon
                icon={isOpen
                  ? "solar:alt-arrow-down-bold"
                  : "solar:alt-arrow-right-bold"}
                width="12"
                height="12"
                class="text-contrast-content/40"
              />
            </button>
            <span
              class="min-w-0 flex-1 truncate text-sm font-medium text-contrast-content"
              >{client.name}</span
            >
            {#if badge}
              <AdminStatBadge value={badge.label} tone={badge.tone} />
            {/if}
            <span class="text-contrast-content/60" aria-hidden="true"
              >Texts</span
            >
            <input
              type="checkbox"
              role="switch"
              class="toggle toggle-success toggle-xs"
              checked={client.textsEnabled}
              disabled={!client.userId || savingId === client.customerId}
              aria-label="Text reminders for {client.name}"
              on:click|preventDefault|stopPropagation={() =>
                toggleTexts(client)}
            />
          </div>
          <p class="pl-8 text-contrast-content">
            {#if client.subscription}
              {client.subscription.seats}
              {client.subscription.seats === 1 ? "seat" : "seats"} ·
            {/if}
            <span class="tabular-nums">{next.amount}</span>
            <span class={next.late ? "text-error" : "text-contrast-content/60"}
              >{next.when}</span
            >
          </p>
          <p class="pl-8 text-contrast-content/60">
            {payment.label}{payment.how ? ` · ${payment.how}` : ""}
          </p>
          {#if payment.warning}
            <p class="pl-8 text-warning">{payment.warning}</p>
          {/if}
          {#if open && summary}
            <p class="pl-8 text-contrast-content/60">
              Reminders: {summary.sent} · {summary.next}
            </p>
          {/if}
          {#if simsOf(client).length}
            <p class="pl-8 text-contrast-content/60">
              {simsSummary(simsOf(client))}
            </p>
          {/if}
          {#each billingProblems(client) as problem}
            <p class="pl-8 text-warning">{problem}</p>
          {/each}
        </div>
        {#if isOpen}
          <div class="bg-base-200/10">
            <AdminBillingDetail
              {client}
              {store}
              onRemind={(invoice) => (reminder = { client, invoice })}
              onUsage={() => (usageClient = client)}
            />
          </div>
        {/if}
      {/each}
    </div>
  {:else}
    <div
      class="overflow-hidden overflow-x-auto rounded-lg border border-base-300 bg-base-100"
    >
      <table class="w-full border-collapse text-left text-xs">
        <thead>
          <tr
            class="border-b-2 border-base-300 bg-base-200/60 text-contrast-content/60"
          >
            <th class="w-8 border-r border-base-300"
              ><span class="sr-only">Details</span></th
            >
            <th class="{th} w-[26%]">Client</th>
            <th class="{th} text-center">Seats</th>
            <th class="{th} w-px">Next payment</th>
            <th class="{th} w-px">Payment method</th>
            <th class={th}>Reminders</th>
            <th class="px-2 py-1.5 font-medium lg:px-3">Texts</th>
          </tr>
        </thead>
        <tbody>
          {#each visible as client (client.customerId)}
            {@const isOpen = openId === client.customerId}
            {@const badge = statusBadge(client)}
            {@const next = nextPayment(client)}
            {@const payment = clientPayment(client)}
            {@const open = client.openInvoices[0]}
            {@const summary =
              open &&
              reminderSummary(open.progress, client.textsEnabled, formatDate)}
            <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
            <tr
              class="cursor-pointer border-b border-base-300 transition-colors hover:bg-base-content/5 {next.late
                ? 'bg-error/5'
                : ''}"
              on:click={() => toggleRow(client)}
            >
              <td class="w-8 border-r border-base-300 px-1 text-center">
                <button
                  type="button"
                  class="inline-grid h-6 w-6 place-items-center rounded align-middle"
                  aria-expanded={isOpen}
                  aria-label="Billing details for {client.name}"
                  on:click|stopPropagation={() => toggleRow(client)}
                >
                  <Icon
                    icon={isOpen
                      ? "solar:alt-arrow-down-bold"
                      : "solar:alt-arrow-right-bold"}
                    width="12"
                    height="12"
                    class="text-contrast-content/40"
                  />
                </button>
              </td>
              <td class={td}>
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="font-medium text-contrast-content"
                    >{client.name}</span
                  >
                  {#if badge}
                    <AdminStatBadge value={badge.label} tone={badge.tone} />
                  {/if}
                </div>
                {#if client.company}
                  <div class="text-contrast-content/60">{client.company}</div>
                {/if}
                {#if simsOf(client).length}
                  <div class="text-contrast-content/60">
                    {simsSummary(simsOf(client))}
                  </div>
                {/if}
                {#each billingProblems(client) as problem}
                  <div class="text-warning">{problem}</div>
                {/each}
              </td>
              <td
                class="{td} text-center font-semibold tabular-nums text-contrast-content"
                >{client.subscription?.seats ?? "—"}</td
              >
              <td class="{td} whitespace-nowrap">
                <div class="font-medium tabular-nums text-contrast-content">
                  {next.amount}
                </div>
                <div
                  class={next.late ? "text-error" : "text-contrast-content/60"}
                >
                  {next.when}
                </div>
              </td>
              <td class={td}>
                <div
                  class="whitespace-nowrap tabular-nums text-contrast-content"
                >
                  {payment.label}
                </div>
                <div class="whitespace-nowrap text-contrast-content/60">
                  {payment.how}
                </div>
                {#if payment.warning}
                  <div class="text-warning">{payment.warning}</div>
                {/if}
              </td>
              <td class={td}>
                {#if open && summary}
                  <div class="flex flex-wrap items-center gap-x-2">
                    <span class="flex items-center gap-1" aria-hidden="true">
                      {#each open.progress.steps as step (step.day)}
                        <span
                          class="h-2 w-2 rounded-full {STEP_DOT[step.state]}"
                          title="{stepLabel(step.day)}: {STEP_STATE[
                            step.state
                          ]}"
                        ></span>
                      {/each}
                    </span>
                    <span class="text-contrast-content">{summary.sent}</span>
                  </div>
                  <div class="text-contrast-content/60">{summary.next}</div>
                {:else}
                  <span class="text-contrast-content/60">Nothing owing</span>
                {/if}
              </td>
              <td class="px-2 py-1.5 lg:px-3">
                <input
                  type="checkbox"
                  role="switch"
                  class="toggle toggle-success toggle-xs align-middle"
                  checked={client.textsEnabled}
                  disabled={!client.userId || savingId === client.customerId}
                  aria-label="Text reminders for {client.name}"
                  on:click|preventDefault|stopPropagation={() =>
                    toggleTexts(client)}
                />
              </td>
            </tr>
            {#if isOpen}
              <tr>
                <td
                  colspan="7"
                  class="border-b border-base-300 bg-base-200/10 p-0"
                >
                  <AdminBillingDetail
                    {client}
                    {store}
                    onRemind={(invoice) => (reminder = { client, invoice })}
                    onUsage={() => (usageClient = client)}
                  />
                </td>
              </tr>
            {/if}
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
{/if}

{#if reminder}
  <BillingReminderModal
    client={reminder.client}
    invoice={reminder.invoice}
    onClose={() => (reminder = null)}
    onSent={onReminderSent}
  />
{/if}

{#if usageClient?.userId}
  <RealtimeUsageModal
    userId={usageClient.userId}
    name={usageClient.name}
    onClose={() => (usageClient = null)}
  />
{/if}
