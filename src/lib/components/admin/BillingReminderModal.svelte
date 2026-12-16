<!-- src/lib/components/admin/BillingReminderModal.svelte -->
<script lang="ts">
  // Review, edit and send one text reminder about one open invoice.
  import Icon from "@iconify/svelte"
  import { X } from "lucide-svelte"
  import {
    adminBillingApi,
    type BillingClient,
    type BillingOpenInvoice,
  } from "$lib/api/adminBillingApi"
  import { formatMoney } from "$lib/utils/adminBilling"

  export let client: BillingClient
  export let invoice: BillingOpenInvoice
  export let onClose: () => void
  export let onSent: (result: { logged?: boolean; dryRun?: boolean }) => void

  const MAX_LENGTH = 500
  // {link} is swapped for a short link of about this length when it is sent.
  const SHORT_LINK_LENGTH = 27

  let message = invoice.defaultMessage
  let sending = false
  let error = ""

  $: length = message.replaceAll("{link}", "x".repeat(SHORT_LINK_LENGTH)).length
  $: canSend = !!message.trim() && length <= MAX_LENGTH && !sending

  function close() {
    if (!sending) onClose()
  }

  async function send() {
    if (!canSend) return
    sending = true
    error = ""
    try {
      onSent(await adminBillingApi.sendReminder(invoice.id, message))
    } catch (err: any) {
      error = err?.message || "Could not send the text"
    } finally {
      sending = false
    }
  }
</script>

<svelte:window on:keydown={(e) => e.key === "Escape" && close()} />

<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
<div
  class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 font-inter backdrop-blur-sm"
  on:click|self={close}
>
  <div
    class="w-full max-w-md overflow-hidden rounded-2xl bg-base-100 shadow-2xl"
    role="dialog"
    aria-modal="true"
    aria-labelledby="billing-reminder-title"
  >
    <div class="flex items-center justify-between px-5 py-4">
      <div class="flex items-center gap-3">
        <div
          class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-base-content/10"
        >
          <Icon
            icon="solar:chat-round-dots-bold-duotone"
            width="18"
            height="18"
            class="text-base-content"
          />
        </div>
        <h4
          id="billing-reminder-title"
          class="text-base font-semibold text-contrast-content"
        >
          Text a reminder
        </h4>
      </div>
      <button
        type="button"
        class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full transition-colors hover:bg-base-200"
        on:click={close}
        disabled={sending}
        aria-label="Close"
      >
        <X class="h-4 w-4 text-contrast-content/60" />
      </button>
    </div>

    <div class="space-y-4 border-y border-base-300 px-5 py-4">
      <dl class="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1 text-sm">
        <dt class="text-contrast-content/60">To</dt>
        <dd class="text-contrast-content">
          {client.name} <span class="tabular-nums">({client.phone})</span>
        </dd>
        <dt class="text-contrast-content/60">Invoice</dt>
        <dd class="text-contrast-content">
          {invoice.number ?? "No number"}, {formatMoney(
            invoice.amountDue,
            invoice.currency,
          )}
        </dd>
      </dl>

      <div>
        <label
          for="billing-reminder-message"
          class="mb-1 block text-sm font-medium text-contrast-content"
          >Message</label
        >
        <textarea
          id="billing-reminder-message"
          class="h-40 w-full resize-none rounded-lg border border-base-300 bg-base-100 px-4 py-3 text-sm text-contrast-content focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          bind:value={message}
          disabled={sending}
        ></textarea>
        <div class="mt-1 flex justify-between gap-3 text-xs">
          <span class="text-contrast-content/60"
            >{"{link}"} becomes a short link to the invoice.</span
          >
          <span
            class="tabular-nums {length > MAX_LENGTH
              ? 'text-error'
              : 'text-contrast-content/60'}">{length}/{MAX_LENGTH}</span
          >
        </div>
      </div>

      {#if error}
        <p class="text-sm text-error" role="alert">{error}</p>
      {/if}
    </div>

    <div class="flex justify-end px-5 py-3">
      <button
        type="button"
        class="rounded-lg bg-base-content px-4 py-2 text-sm font-medium text-base-100 transition-colors hover:bg-base-content/90 disabled:opacity-50"
        on:click={send}
        disabled={!canSend}
      >
        {sending ? "Sending..." : "Send text"}
      </button>
    </div>
  </div>
</div>
