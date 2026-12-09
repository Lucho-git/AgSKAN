<script lang="ts">
  // Agworld: what we are connected to, what we can read, and what we could
  // hand back. Read-only. The old test explorer lives on at ./legacy.
  import { onMount } from "svelte"
  import Icon from "@iconify/svelte"
  import { goto } from "$app/navigation"
  import { page } from "$app/stores"
  import { userSettingsStore } from "$lib/stores/userSettingsStore"
  import { agworldAccountStore, type AgworldAccount } from "$lib/api/agworldApi"
  import { agworldBusy, agworldRate } from "$lib/agworld/client"
  import ConnectionScreen from "./ConnectionScreen.svelte"
  import CatalogScreen from "./CatalogScreen.svelte"
  import JobsScreen from "./JobsScreen.svelte"
  import FieldsScreen from "./FieldsScreen.svelte"
  import ReplayScreen from "./ReplayScreen.svelte"
  import SendScreen from "./SendScreen.svelte"
  import LogScreen from "./LogScreen.svelte"

  // Internal tool: same guard as the old explorer.
  $: if (!$userSettingsStore.devToolsEnabled) goto("/account")

  const TABS = [
    {
      id: "connection",
      label: "Connection",
      icon: "solar:plug-circle-bold-duotone",
    },
    {
      id: "data",
      label: "What we can get",
      icon: "solar:database-bold-duotone",
    },
    { id: "jobs", label: "Jobs", icon: "solar:clipboard-list-bold-duotone" },
    { id: "fields", label: "Fields", icon: "solar:map-bold-duotone" },
    {
      id: "replay",
      label: "Field replay",
      icon: "solar:play-circle-bold-duotone",
    },
    {
      id: "send",
      label: "Send to Agworld",
      icon: "solar:upload-square-bold-duotone",
    },
    { id: "log", label: "Activity log", icon: "solar:history-bold-duotone" },
  ] as const
  type TabId = (typeof TABS)[number]["id"]

  let accounts: AgworldAccount[] = []
  let loading = true
  let accountId: string | null = null
  /** A job handed from one screen to another (Jobs → Send, Send → Jobs). */
  let handJobId: string | null = null

  $: tab = (TABS.find((t) => t.id === $page.url.searchParams.get("tab"))?.id ??
    "connection") as TabId
  $: account = accounts.find((a) => a.id === accountId) ?? null
  $: rate = $agworldRate.v3

  async function refreshAccounts(pick?: string) {
    accounts = await agworldAccountStore.getAll()
    const wanted = pick ?? accountId ?? $page.url.searchParams.get("account")
    accountId =
      accounts.find((a) => a.id === wanted)?.id ?? accounts[0]?.id ?? null
    loading = false
  }

  onMount(() => {
    refreshAccounts()
  })

  function setTab(id: TabId) {
    const url = new URL($page.url)
    url.searchParams.set("tab", id)
    if (accountId) url.searchParams.set("account", accountId)
    goto(url, { replaceState: true, noScroll: true, keepFocus: true })
  }

  function pickAccount(id: string) {
    accountId = id
    handJobId = null
    const url = new URL($page.url)
    url.searchParams.set("account", id)
    goto(url, { replaceState: true, noScroll: true, keepFocus: true })
  }

  function openJob(e: CustomEvent<string>) {
    handJobId = e.detail
    setTab("jobs")
  }

  function sendJob(e: CustomEvent<string>) {
    handJobId = e.detail
    setTab("send")
  }
</script>

<div class="agw">
  <header class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-3">
      <Icon
        icon="solar:cloud-check-bold-duotone"
        width="26"
        height="26"
        class="text-primary"
      />
      <div>
        <h1 class="text-xl font-bold text-contrast-content">Agworld</h1>
        <p class="text-xs text-contrast-content/60">
          What we can read from a customer's Agworld, and what we can hand back.
        </p>
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      {#if $agworldBusy > 0}
        <span
          class="flex items-center gap-1.5 text-xs text-contrast-content/60"
        >
          <span class="loading loading-spinner loading-xs"></span>
          {$agworldBusy} call{$agworldBusy > 1 ? "s" : ""}
        </span>
      {/if}
      {#if rate.remaining !== null}
        <span
          class="pill"
          title="Agworld allows {rate.limit ?? 300} calls a minute"
        >
          {rate.remaining} calls left this minute
        </span>
      {/if}
      {#if accounts.length > 1}
        <select
          class="select select-bordered select-sm"
          value={accountId}
          on:change={(e) => pickAccount(e.currentTarget.value)}
          aria-label="Agworld account"
        >
          {#each accounts as a (a.id)}
            <option value={a.id}>{a.name}</option>
          {/each}
        </select>
      {/if}
    </div>
  </header>

  <nav class="tabs-row" aria-label="Agworld sections">
    {#each TABS as t (t.id)}
      <button
        class="tab-btn"
        class:active={tab === t.id}
        on:click={() => setTab(t.id)}
      >
        <Icon icon={t.icon} width="16" height="16" />
        {t.label}
      </button>
    {/each}
  </nav>

  {#if loading}
    <p class="py-10 text-center text-sm text-contrast-content/60">
      <span class="loading loading-spinner loading-sm"></span>
    </p>
  {:else if tab === "connection" || !account}
    <ConnectionScreen
      {accounts}
      {account}
      on:changed={(e) => refreshAccounts(e.detail)}
      on:pick={(e) => pickAccount(e.detail)}
    />
  {:else}
    {#key account.id}
      {#if tab === "data"}
        <CatalogScreen {account} />
      {:else if tab === "jobs"}
        <JobsScreen {account} openId={handJobId} on:send={sendJob} />
      {:else if tab === "fields"}
        <FieldsScreen {account} />
      {:else if tab === "replay"}
        <ReplayScreen {account} />
      {:else if tab === "send"}
        <SendScreen {account} jobId={handJobId} on:openjob={openJob} />
      {:else if tab === "log"}
        <LogScreen {account} />
      {/if}
    {/key}
  {/if}

  <p class="mt-8 text-xs text-contrast-content/40">
    Read-only: nothing on these screens changes anything in Agworld.
    <a class="underline" href="/account/integrations/agworld/legacy"
      >Old test explorer</a
    >
  </p>
</div>

<style>
  .agw {
    color: oklch(var(--contrast-content));
  }
  .tabs-row {
    display: flex;
    gap: 4px;
    overflow-x: auto;
    border-bottom: 1px solid oklch(var(--b3));
    margin-bottom: 16px;
    scrollbar-width: none;
  }
  .tab-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 9px 12px;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    color: oklch(var(--contrast-content) / 0.55);
    border-bottom: 2px solid transparent;
    margin-bottom: -1px;
  }
  .tab-btn:hover {
    color: oklch(var(--contrast-content) / 0.85);
  }
  .tab-btn.active {
    color: oklch(var(--contrast-content));
    border-bottom-color: #17a34a;
  }
  .pill {
    font-size: 11px;
    padding: 3px 8px;
    border-radius: 999px;
    background: oklch(var(--b2));
    border: 1px solid oklch(var(--b3));
    color: oklch(var(--contrast-content) / 0.7);
  }

  /* Shared by every Agworld screen. */
  .agw :global(.card-x) {
    background: oklch(var(--b2));
    border: 1px solid oklch(var(--b3));
    border-radius: 12px;
    padding: 16px;
  }
  .agw :global(.h2-x) {
    font-size: 14px;
    font-weight: 700;
    color: oklch(var(--contrast-content));
  }
  .agw :global(.muted) {
    color: oklch(var(--contrast-content) / 0.6);
  }
  .agw :global(.faint) {
    color: oklch(var(--contrast-content) / 0.4);
  }
  .agw :global(.label-x) {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: oklch(var(--contrast-content) / 0.5);
  }
  .agw :global(.tag) {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 999px;
    white-space: nowrap;
    background: oklch(var(--b3));
    color: oklch(var(--contrast-content) / 0.75);
  }
  .agw :global(.tag.ok),
  .agw :global(.tag.done) {
    background: rgb(23 163 74 / 0.16);
    color: #15803d;
  }
  .agw :global(.tag.open) {
    background: rgb(37 99 235 / 0.15);
    color: #2563eb;
  }
  .agw :global(.tag.progress),
  .agw :global(.tag.soon),
  .agw :global(.tag.part) {
    background: rgb(217 119 6 / 0.16);
    color: #b45309;
  }
  .agw :global(.tag.no) {
    background: rgb(220 38 38 / 0.13);
    color: #dc2626;
  }
  :global(.dark) .agw :global(.tag.ok),
  :global(.dark) .agw :global(.tag.done),
  :global([data-theme="skanthemedark"]) .agw :global(.tag.ok),
  :global([data-theme="skanthemedark"]) .agw :global(.tag.done) {
    color: #4ade80;
  }
  :global(.dark) .agw :global(.tag.open),
  :global([data-theme="skanthemedark"]) .agw :global(.tag.open) {
    color: #93c5fd;
  }
  :global(.dark) .agw :global(.tag.progress),
  :global(.dark) .agw :global(.tag.soon),
  :global(.dark) .agw :global(.tag.part),
  :global([data-theme="skanthemedark"]) .agw :global(.tag.progress),
  :global([data-theme="skanthemedark"]) .agw :global(.tag.soon),
  :global([data-theme="skanthemedark"]) .agw :global(.tag.part) {
    color: #fbbf24;
  }
  :global(.dark) .agw :global(.tag.no),
  :global([data-theme="skanthemedark"]) .agw :global(.tag.no) {
    color: #f87171;
  }
  .agw :global(.row-btn) {
    width: 100%;
    text-align: left;
    display: block;
  }
  .agw :global(.row-btn:hover) {
    background: oklch(var(--b3) / 0.5);
  }
  .agw :global(table.tbl) {
    width: 100%;
    font-size: 13px;
    border-collapse: collapse;
  }
  .agw :global(table.tbl th) {
    text-align: left;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    padding: 6px 10px;
    color: oklch(var(--contrast-content) / 0.5);
    border-bottom: 1px solid oklch(var(--b3));
    white-space: nowrap;
  }
  .agw :global(table.tbl td) {
    padding: 8px 10px;
    border-bottom: 1px solid oklch(var(--b3) / 0.6);
    vertical-align: top;
  }
  .agw :global(table.tbl td.r),
  .agw :global(table.tbl th.r) {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .agw :global(pre.raw) {
    font-size: 11px;
    line-height: 1.45;
    background: oklch(var(--b3) / 0.6);
    border-radius: 8px;
    padding: 12px;
    overflow: auto;
    max-height: 420px;
    white-space: pre;
  }
</style>
