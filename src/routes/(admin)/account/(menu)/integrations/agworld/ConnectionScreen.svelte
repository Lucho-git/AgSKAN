<script lang="ts">
  // The saved connections, and a quick check of what the picked one can do.
  // The key itself is never shown.
  import { createEventDispatcher } from "svelte"
  import Icon from "@iconify/svelte"
  import { toast } from "svelte-sonner"
  import {
    agworldAccountStore,
    AGWORLD_INSTANCES,
    type AgworldAccount,
  } from "$lib/api/agworldApi"
  import {
    agGet,
    agCount,
    agworldRate,
    clearAgworldCache,
    growerPath,
  } from "$lib/agworld/client"
  import { ago, fmtDate, num } from "$lib/agworld/format"

  export let accounts: AgworldAccount[] = []

  // What Agworld needs to register AgSKAN for customer sign-in (OAuth).
  const SIGN_IN_PATH = "/account/integrations/agworld/signed-in"
  const SIGN_OUT_PATH = "/account/integrations/agworld"
  const SCOPES = [
    "openid",
    "read:growers_info",
    "read:activities_all_types",
    "read:activities_financials",
    "write:actuals",
  ]
  const site = "https://www.skanfarming.com.au"
  export let account: AgworldAccount | null = null

  const dispatch = createEventDispatcher<{
    changed: string | undefined
    pick: string
  }>()

  // "off" is an expected no: the call was refused because of how we are
  // signed in, not because something is broken.
  type Check = {
    id: string
    label: string
    state: "wait" | "ok" | "off" | "fail"
    note: string
  }

  const CHECKS = [
    { id: "fields", label: "Farms and fields" },
    { id: "jobs", label: "Plans and actuals" },
    { id: "costs", label: "Job costs" },
    { id: "write", label: "Write actuals" },
  ]
  const blank = (): Check[] =>
    CHECKS.map((c) => ({ ...c, state: "wait", note: "" }))

  let checks: Check[] = blank()
  let owner: string | null = null
  let growerName: string | null = null
  let testedAt: number | null = null
  let testing = false
  let testedFor: string | null = null

  $: if (account && testedFor !== account.id) runChecks(account, false)

  function set(id: string, state: Check["state"], note: string) {
    checks = checks.map((c) => (c.id === id ? { ...c, state, note } : c))
  }

  async function runChecks(a: AgworldAccount, fresh: boolean) {
    testedFor = a.id
    testing = true
    checks = blank()
    owner = null
    growerName = null
    if (fresh) clearAgworldCache(a.id)

    const me = agGet(a, "/api/v3/users/me").then((r) => {
      owner = r.ok ? (r.json?.data?.attributes?.name ?? null) : null
    })
    const growers = agGet(a, "/api/v3/growers", { "page[size]": 100 }).then(
      (r) => {
        if (!r.ok) return
        const list: any[] = r.json?.data ?? []
        growerName =
          list.find((g) => g.id === a.growerId)?.attributes?.name ?? null
      },
    )
    const fields = Promise.all([
      agCount(a, growerPath(a, "/farms")),
      agCount(a, growerPath(a, "/fields")),
    ]).then(([farms, flds]) => {
      if (farms.ok && flds.ok)
        set(
          "fields",
          "ok",
          `${num(farms.count ?? 0, 0)} farms · ${num(flds.count ?? 0, 0)} fields`,
        )
      else set("fields", "fail", farms.error ?? flds.error ?? "No answer")
    })
    const jobs = Promise.all([
      agGet(a, growerPath(a, "/plans"), {
        "page[size]": 1,
        "stats[total]": "count",
      }),
      agCount(a, growerPath(a, "/actuals")),
    ]).then(([plans, actuals]) => {
      if (!plans.ok || !actuals.ok) {
        const why = plans.error ?? actuals.error ?? "No answer"
        set("jobs", "fail", why)
        set("costs", "fail", why)
        return
      }
      set(
        "jobs",
        "ok",
        `${num(plans.total ?? 0, 0)} plans · ${num(actuals.count ?? 0, 0)} actuals`,
      )
      const sample = plans.json?.data?.[0]?.attributes
      if (sample && "total_cost" in sample) set("costs", "ok", "On every job")
      else set("costs", "off", "Not shared with this key")
    })
    // A read of the write queue: only a signed-in customer may see it.
    const write = agGet(a, growerPath(a, "/actual-requests"), {
      "page[size]": 1,
    }).then((r) => {
      if (r.ok) set("write", "ok", "On")
      else if (r.status === 401 || r.status === 403)
        set("write", "off", "Off: an API key is read-only")
      else set("write", "fail", r.error ?? "No answer")
    })

    await Promise.all([me, growers, fields, jobs, write])
    testedAt = Date.now()
    testing = false
  }

  // --- Add / remove ---
  let adding = false
  let saving = false
  let form = { name: "", key: "", instance: "au", growerId: "" }

  async function addAccount() {
    if (!form.name.trim() || !form.key.trim()) {
      toast.error("A name and a key are both needed")
      return
    }
    saving = true
    try {
      let growerId = form.growerId.trim()
      const probe: AgworldAccount = {
        id: "new",
        name: form.name.trim(),
        apiKey: form.key.trim(),
        instance: form.instance,
        growerId,
        createdAt: new Date().toISOString(),
      }
      const r = await agGet(
        probe,
        "/api/v3/growers",
        { "page[size]": 100 },
        { fresh: true },
      )
      clearAgworldCache("new")
      if (!r.ok) {
        toast.error(
          `Agworld did not accept that key (${r.status || "no answer"})`,
        )
        return
      }
      const list: any[] = r.json?.data ?? []
      if (!growerId && list.length === 1) growerId = list[0].id
      if (!growerId) {
        toast.error(
          `This key sees ${list.length} growers. Enter the grower ID to use.`,
        )
        return
      }
      const saved = await agworldAccountStore.add(
        probe.name,
        probe.apiKey,
        probe.instance,
        growerId,
      )
      if (!saved) {
        toast.error("Could not save the account")
        return
      }
      form = { name: "", key: "", instance: "au", growerId: "" }
      adding = false
      toast.success("Connected")
      dispatch("changed", saved.id)
    } finally {
      saving = false
    }
  }

  async function removeAccount(a: AgworldAccount) {
    if (
      !confirm(
        `Remove the saved connection "${a.name}"? Nothing changes in Agworld.`,
      )
    )
      return
    await agworldAccountStore.remove(a.id)
    clearAgworldCache(a.id)
    dispatch("changed", undefined)
  }
</script>

<div class="grid gap-4 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
  <section class="space-y-3">
    <div class="flex items-center justify-between">
      <h2 class="h2-x">Connected customers</h2>
      <button class="btn btn-ghost btn-xs" on:click={() => (adding = !adding)}>
        <Icon
          icon={adding ? "solar:close-circle-bold" : "solar:add-circle-bold"}
          width="14"
          height="14"
        />
        {adding ? "Cancel" : "Add"}
      </button>
    </div>

    {#if adding}
      <form class="card-x space-y-2" on:submit|preventDefault={addAccount}>
        <input
          class="input input-bordered input-sm w-full"
          placeholder="Customer name"
          bind:value={form.name}
        />
        <input
          class="input input-bordered input-sm w-full"
          type="password"
          autocomplete="off"
          placeholder="Agworld API key"
          bind:value={form.key}
        />
        <div class="flex gap-2">
          <select
            class="select select-bordered select-sm"
            bind:value={form.instance}
            aria-label="Region"
          >
            {#each Object.entries(AGWORLD_INSTANCES) as [id, inst] (id)}
              <option value={id}>{inst.label}</option>
            {/each}
          </select>
          <input
            class="input input-bordered input-sm min-w-0 flex-1"
            placeholder="Grower ID (found for you if there is one)"
            bind:value={form.growerId}
          />
        </div>
        <button class="btn btn-primary btn-sm w-full" disabled={saving}>
          {saving ? "Checking with Agworld…" : "Connect"}
        </button>
        <p class="faint text-xs">
          The key is checked with Agworld, saved, and not shown again.
        </p>
      </form>
    {/if}

    {#if accounts.length === 0 && !adding}
      <div class="card-x text-center">
        <p class="text-sm font-semibold">No Agworld customers connected</p>
        <p class="muted mt-1 text-xs">
          Add one with an API key from Agworld staff.
        </p>
      </div>
    {/if}

    {#each accounts as a (a.id)}
      <div class="card-x" class:picked={a.id === account?.id}>
        <button
          class="row-btn !bg-transparent"
          on:click={() => dispatch("pick", a.id)}
        >
          <div class="flex items-center justify-between gap-2">
            <span class="truncate text-sm font-bold">{a.name}</span>
            <span class="tag"
              >{AGWORLD_INSTANCES[a.instance]?.label ?? a.instance}</span
            >
          </div>
          <p class="muted mt-1 text-xs">
            {a.linkedProfileLabel
              ? `Linked to ${a.linkedProfileLabel}`
              : a.linkedMapId
                ? "Linked to an AgSKAN map"
                : "Not linked to an AgSKAN map"}
          </p>
          <p class="faint mt-0.5 text-xs">
            Added {fmtDate(a.createdAt)} · API key saved
          </p>
        </button>
        <div class="mt-2 flex justify-end">
          <button
            class="btn btn-ghost btn-xs text-error"
            on:click={() => removeAccount(a)}>Remove</button
          >
        </div>
      </div>
    {/each}
  </section>

  {#if account}
    <section class="space-y-4">
      <div class="card-x">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="text-base font-bold">{growerName ?? account.name}</h2>
            <p class="muted text-xs">
              {AGWORLD_INSTANCES[account.instance]?.label ?? account.instance} ·
              signed in with an API key
            </p>
          </div>
          <button
            class="btn btn-outline btn-sm"
            disabled={testing}
            on:click={() => account && runChecks(account, true)}
          >
            {#if testing}<span class="loading loading-spinner loading-xs"
              ></span>{/if}
            Test again
          </button>
        </div>
        <dl class="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-3">
          <div>
            <dt class="label-x">Key belongs to</dt>
            <dd class="text-sm font-semibold">
              {owner ?? (testing ? "…" : "Unknown")}
            </dd>
          </div>
          <div>
            <dt class="label-x">Last tested</dt>
            <dd class="text-sm font-semibold">
              {testedAt ? ago(testedAt) : "…"}
            </dd>
          </div>
          <div>
            <dt class="label-x">Calls left this minute</dt>
            <dd class="text-sm font-semibold">
              {$agworldRate.v3.remaining ?? "–"}{$agworldRate.v3.limit
                ? ` of ${$agworldRate.v3.limit}`
                : ""}
            </dd>
          </div>
        </dl>
      </div>

      <div class="card-x">
        <h2 class="h2-x mb-1">Checks</h2>
        <ul class="cx-list">
          {#each checks as c (c.id)}
            <li class="cx-row">
              <span class="cx-dot {c.state}"></span>
              <span class="cx-name">{c.label}</span>
              <span class="cx-note" class:bad={c.state === "fail"}>
                {c.state === "wait" ? "…" : c.note}
              </span>
            </li>
          {/each}
        </ul>
      </div>

      <details class="card-x cx-oauth">
        <summary>
          <span class="h2-x">Customer sign-in</span>
          <span class="tag soon">Waiting on Agworld</span>
        </summary>
        <p class="muted mt-2 text-sm">
          Needed to write actuals. Agworld registers AgSKAN with these, then
          sends an app ID and secret.
        </p>
        <dl class="cx-kv">
          <dt>Redirect</dt>
          <dd>{site}{SIGN_IN_PATH}</dd>
          <dt>Sign-out</dt>
          <dd>{site}{SIGN_OUT_PATH}</dd>
          <dt>Scopes</dt>
          <dd>{SCOPES.join(" ")}</dd>
        </dl>
      </details>
    </section>
  {/if}
</div>

<style>
  .picked {
    border-color: #17a34a;
  }
  .cx-row {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding: 8px 0;
    border-top: 1px solid oklch(var(--b3) / 0.6);
    font-size: 13px;
  }
  .cx-row:first-child {
    border-top: 0;
  }
  .cx-dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: oklch(var(--b3));
    transform: translateY(-1px);
  }
  .cx-dot.ok {
    background: #22c55e;
  }
  .cx-dot.fail {
    background: #ef4444;
  }
  .cx-dot.wait {
    opacity: 0.5;
  }
  .cx-name {
    font-weight: 600;
  }
  .cx-note {
    margin-left: auto;
    text-align: right;
    font-variant-numeric: tabular-nums;
    opacity: 0.7;
  }
  .cx-note.bad {
    color: #ef4444;
    opacity: 1;
  }
  .cx-oauth summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    cursor: pointer;
    list-style: none;
  }
  .cx-oauth summary::-webkit-details-marker {
    display: none;
  }
  .cx-kv {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 4px 12px;
    margin-top: 10px;
    font-size: 12px;
  }
  .cx-kv dt {
    opacity: 0.6;
  }
  .cx-kv dd {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    overflow-wrap: anywhere;
  }
</style>
