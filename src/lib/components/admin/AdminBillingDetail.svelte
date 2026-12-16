<!-- src/lib/components/admin/AdminBillingDetail.svelte -->
<!-- Expanded row of the admin Billing tab: settings, invoices and reminders. -->
<script lang="ts">
  import type {
    BillingClient,
    BillingOpenInvoice,
    BillingReminderStep,
  } from "$lib/api/adminBillingApi"
  import {
    STEP_DOT,
    STEP_STATE,
    clientPayment,
    collectionLabel,
    formatMoney,
    methodLabel,
    paymentSettingsLabel,
    stepLabel,
  } from "$lib/utils/adminBilling"
  import { formatDate } from "$lib/utils/adminFormat"

  export let client: BillingClient
  export let onRemind: (invoice: BillingOpenInvoice) => void

  const heading = "text-xs font-semibold text-contrast-content"

  function blockedReason(c: BillingClient): string {
    if (!c.userId) return "Not linked to an AgSKAN account"
    if (!c.phone) return "No mobile number"
    if (!c.textsEnabled) return "Texts are off"
    return ""
  }

  function stepDetail(
    step: BillingReminderStep,
    textsEnabled: boolean,
  ): string {
    if (step.state === "sent") return `Sent ${formatDate(step.sentAt)}`
    if (step.state === "skipped") return STEP_STATE.skipped
    if (!textsEnabled) return "Texts off"
    return step.state === "upcoming" ? formatDate(step.date) : STEP_STATE.due
  }

  function invoiceNumber(id: string | null): string {
    const known = [...client.openInvoices, ...(client.payments ?? [])]
    return known.find((i) => i.id === id)?.number ?? "Earlier invoice"
  }

  $: sub = client.subscription
  $: blocked = blockedReason(client)
  $: payment = clientPayment(client)
</script>

<div
  class="grid gap-4 px-3 py-3 text-xs sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] sm:gap-6"
>
  <div>
    <h3 class={heading}>Billing settings</h3>
    <dl
      class="mt-1.5 grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 [&>dd]:min-w-0 [&>dd]:break-words [&>dd]:text-contrast-content [&>dt]:text-contrast-content/60"
    >
      {#if sub}
        <dt>Billing</dt>
        <dd>{paymentSettingsLabel(sub)}</dd>
        {#if sub.collectionMethod === "charge_automatically"}
          <dt>Charged to</dt>
          <dd>
            {payment.label}{#if payment.warning}
              <span class="block text-warning">{payment.warning}</span>
            {/if}
          </dd>
        {/if}
        <dt>Next renewal</dt>
        <dd>
          {#if sub.nextInvoice}
            {formatMoney(sub.nextInvoice.amount, sub.nextInvoice.currency)}, {sub.collectionMethod ===
            "send_invoice"
              ? `emailed ${formatDate(sub.nextInvoice.issuedAt)}, due ${formatDate(sub.nextInvoice.dueAt)}`
              : `charged ${formatDate(sub.nextInvoice.dueAt)}`}
          {:else if sub.cancelAt}
            None, ends {formatDate(sub.cancelAt)}
          {:else}
            Not available
          {/if}
        </dd>
      {/if}
      <dt>Invoices to</dt>
      <dd>{client.billingEmail ?? "No email in Stripe"}</dd>
      <dt>Login</dt>
      <dd>{client.loginEmail ?? "Not linked"}</dd>
      <dt>Texts to</dt>
      <dd class="tabular-nums">{client.phone ?? "No mobile number"}</dd>
    </dl>
    <a
      class="mt-2 inline-block font-medium text-contrast-content underline underline-offset-2 hover:no-underline"
      href="https://dashboard.stripe.com/customers/{client.customerId}"
      target="_blank"
      rel="noopener noreferrer"
    >
      Open in Stripe
    </a>
  </div>

  <div class="min-w-0 space-y-3">
    <div>
      <h3 class={heading}>Invoices</h3>
      <ul class="mt-1 divide-y divide-base-300">
        {#each client.openInvoices as invoice (invoice.id)}
          {@const late = !!invoice.dueAt && invoice.progress.daysOverdue >= 1}
          <li class="py-1.5">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span class="font-medium tabular-nums text-contrast-content"
                >{formatMoney(invoice.amountDue, invoice.currency)}</span
              >
              <span class={late ? "text-error" : "text-contrast-content"}>
                {invoice.dueAt
                  ? `Unpaid, ${late ? "was due" : "due"} ${formatDate(invoice.dueAt)}`
                  : "Unpaid"}
              </span>
              <span class="text-contrast-content/60"
                >{collectionLabel(invoice.collectionMethod)}</span
              >
              <span class="text-contrast-content/60"
                >{invoice.number ?? ""}</span
              >
              <span class="ml-auto flex items-center gap-2">
                {#if blocked}
                  <span class="text-contrast-content/60">{blocked}</span>
                {/if}
                <button
                  type="button"
                  class="btn btn-xs border-base-300 bg-base-100 hover:bg-base-200"
                  disabled={!!blocked}
                  on:click={() => onRemind(invoice)}
                >
                  Text a reminder
                </button>
              </span>
            </div>
            <ol class="mt-1.5 grid gap-x-2 gap-y-1 sm:grid-cols-5">
              {#each invoice.progress.steps as step (step.day)}
                <li class="flex items-baseline gap-1.5 sm:block">
                  <span class="inline-flex items-center gap-1.5">
                    <span
                      class="h-2 w-2 flex-shrink-0 rounded-full {STEP_DOT[
                        step.state
                      ]}"
                      aria-hidden="true"
                    ></span>
                    <span class="text-contrast-content"
                      >{stepLabel(step.day)}</span
                    >
                  </span>
                  <span class="text-contrast-content/60 sm:block"
                    >{stepDetail(step, client.textsEnabled)}</span
                  >
                </li>
              {/each}
            </ol>
          </li>
        {/each}
        {#each client.payments ?? [] as paid (paid.id)}
          <li class="flex flex-wrap gap-x-3 gap-y-0.5 py-1.5">
            <span class="font-medium tabular-nums text-contrast-content"
              >{formatMoney(paid.amount, paid.currency)}</span
            >
            <span class="text-contrast-content"
              >Paid {formatDate(paid.paidAt)}</span
            >
            <span class="tabular-nums text-contrast-content"
              >{methodLabel(paid.method)}</span
            >
            <span class="text-contrast-content/60"
              >{collectionLabel(paid.collectionMethod)}</span
            >
            <span class="text-contrast-content/60">{paid.number ?? ""}</span>
          </li>
        {/each}
      </ul>
      {#if client.payments === null}
        <p class="mt-1 text-contrast-content/60">
          Couldn't load paid invoices. Refresh to try again.
        </p>
      {:else if client.payments.length + client.openInvoices.length === 0}
        <p class="mt-1 text-contrast-content/60">No invoices yet.</p>
      {/if}
    </div>

    <div>
      <h3 class={heading}>Text reminders sent</h3>
      {#if client.history.length === 0}
        <p class="mt-1 text-contrast-content/60">None yet.</p>
      {:else}
        <ul class="mt-1 max-h-32 space-y-0.5 overflow-y-auto">
          {#each client.history as item}
            <li class="flex flex-wrap gap-x-3 text-contrast-content/60">
              <span class="tabular-nums text-contrast-content"
                >{formatDate(item.sentAt)}</span
              >
              <span
                >{item.source === "manual" || item.day === null
                  ? "Sent by hand"
                  : stepLabel(item.day)}</span
              >
              <span>{invoiceNumber(item.invoiceId)}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </div>
</div>
