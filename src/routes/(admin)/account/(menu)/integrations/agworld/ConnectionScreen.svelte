<script lang="ts">
  // Screen 1: who we are connected to and what that connection can do,
  // tested live. The key itself is never shown.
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
  import { ago, fmtDate } from "$lib/agworld/format"

  export let accounts: AgworldAccount[] = []

  // What Agworld needs from us to register AgSKAN for customer sign-in. Their
  // docs: we give them our return and sign-out addresses, they give back an
  // app ID and secret. Nothing here is a secret.
  const SIGN_IN_PATH = "/account/integrations/agworld/signed-in"
  const SIGN_OUT_PATH = "/account/integrations/agworld"
  const SCOPES = [
    "openid",
    "read:growers_info",
    "read:activities_all_types",
    "read:activities_financials",
    "write:actuals",
  ]
  // The address the app's own invite links use.
  const site = "https://www.skanfarming.com.au"
  export let account: AgworldAccount | null = null

  const dispatch = createEventDispatcher<{
    changed: string | undefined
    pick: string
  }>()

  type Check = {
    id: string
    label: string
    state: "wait" | "yes" | "no"
    note: string
  }

  const BLANK: Check[] = [
    {
      id: "farm",
      label: "Read farms, fields and boundaries",
      state: "wait",
      note: "",
    },
    {
      id: "jobs",
      label: "Read plans, work orders and actuals",
      state: "wait",
      note: "",
    },
    { id: "costs", label: "Read costs on jobs", state: "wait", note: "" },
    { id: "write", label: "Create actuals", state: "wait", note: "" },
    {
      id: "hooks",
      label: "Be told when a job changes",
      state: "wait",
      note: "",
    },
    {
      id: "layers",
      label: "Picture layers on fields",
      state: "wait",
      note: "",
    },
    { id: "frames", label: "Info cards on fields", state: "wait", note: "" },
    { id: "rx", label: "Prescription maps", state: "wait", note: "" },
  ]

  let checks: Check[] = BLANK.map((c) => ({ ...c }))
  let owner: string | null = null
  let growerName: string | null = null
  let growersSeen: number | null = null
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
    checks = BLANK.map((c) => ({ ...c }))
    owner = null
    growerName = null
    growersSeen = null
    if (fresh) clearAgworldCache(a.id)

    const me = agGet(a, "/api/v3/users/me").then((r) => {
      owner = r.ok ? (r.json?.data?.attributes?.name ?? null) : null
    })
    const growers = agGet(a, "/api/v3/growers", { "page[size]": 100 }).then(
      (r) => {
        if (!r.ok) return
        const list: any[] = r.json?.data ?? []
        growersSeen = list.length
        growerName =
          list.find((g) => g.id === a.growerId)?.attributes?.name ?? null
      },
    )
    const farm = Promise.all([
      agCount(a, growerPath(a, "/farms")),
      agCount(a, growerPath(a, "/fields")),
    ]).then(([farms, fields]) => {
      if (farms.ok && fields.ok)
        set("farm", "yes", `${farms.count} farms, ${fields.count} fields`)
      else set("farm", "no", farms.error ?? fields.error ?? "")
    })
    const jobs = Promise.all([
      agGet(a, growerPath(a, "/plans"), {
        "page[size]": 1,
        "stats[total]": "count",
      }),
      agCount(a, growerPath(a, "/actuals")),
    ]).then(([plans, actuals]) => {
      if (plans.ok && actuals.ok) {
        set(
          "jobs",
          "yes",
          `${plans.total ?? "?"} plans, ${actuals.count} actuals`,
        )
        const sample = plans.json?.data?.[0]?.attributes
        if (sample && "total_cost" in sample)
          set("costs", "yes", "Cost per job and per hectare")
        else set("costs", "no", "No cost figures on the jobs this key can see")
      } else {
        set("jobs", "no", plans.error ?? actuals.error ?? "")
        set("costs", "no", "")
      }
    })
    const write = agGet(a, growerPath(a, "/actual-requests"), {
      "page[size]": 1,
    }).then((r) => {
      if (r.ok) set("write", "yes", "Write access is on")
      else if (r.status === 401)
        set(
          "write",
          "no",
          "An API key cannot write. Needs the customer to sign in to Agworld from AgSKAN, and Agworld to switch writing on for us.",
        )
      else set("write", "no", r.error ?? "")
    })
    const hooks = agGet(a, "/api/v3/webhooks/subscriptions").then((r) => {
      if (r.ok) set("hooks", "yes", "Webhooks available")
      else
        set(
          "hooks",
          "no",
          r.status === 403 || r.status === 401
            ? "Needs customer sign-in, not an API key"
            : (r.error ?? ""),
        )
    })
    const layers = agGet(a, "/api/layers", { "page[size]": 1 }).then((r) => {
      if (r.ok)
        set("layers", "yes", "Can be read. Uploading one has not been tried.")
      else set("layers", "no", r.error ?? "")
    })
    const frames = agGet(a, "/api/frames", { "page[size]": 1 }).then((r) => {
      if (r.ok) set("frames", "yes", "Available")
      else
        set(
          "frames",
          "no",
          r.status === 400 || r.status === 401
            ? "Needs customer sign-in, not an API key"
            : (r.error ?? ""),
        )
    })
    const rx = agGet(a, "/api/prescriptions", { "page[size]": 1 }).then((r) => {
      if (r.ok) set("rx", "yes", "Available")
      else
        set(
          "rx",
          "no",
          r.status === 402
            ? "Blocked on this customer's Agworld plan"
            : (r.error ?? ""),
        )
    })

    await Promise.all([
      me,
      growers,
      farm,
      jobs,
      write,
      hooks,
      layers,
      frames,
      rx,
    ])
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
        <dl class="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
          <div>
            <dt class="label-x">Key belongs to</dt>
            <dd class="text-sm font-semibold">
              {owner ?? (testing ? "…" : "Unknown")}
            </dd>
          </div>
          <div>
            <dt class="label-x">Growers this key sees</dt>
            <dd class="text-sm font-semibold">
              {growersSeen ?? (testing ? "…" : "–")}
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
        <h2 class="h2-x mb-1">What this connection can do</h2>
        <p class="muted mb-3 text-xs">
          Each line is tested against Agworld just now, not assumed.
        </p>
        <ul class="divide-y divide-base-300/60">
          {#each checks as c (c.id)}
            <li class="flex items-start gap-3 py-2.5">
              {#if c.state === "wait"}
                <span class="loading loading-spinner loading-xs mt-0.5"></span>
              {:else if c.state === "yes"}
                <Icon
                  icon="solar:check-circle-bold"
                  width="18"
                  height="18"
                  class="mt-0.5 shrink-0 text-green-600"
                />
              {:else}
                <Icon
                  icon="solar:close-circle-bold"
                  width="18"
                  height="18"
                  class="mt-0.5 shrink-0 text-red-500"
                />
              {/if}
              <div class="min-w-0">
                <p class="text-sm font-semibold">{c.label}</p>
                {#if c.note}<p class="muted text-xs">{c.note}</p>{/if}
              </div>
            </li>
          {/each}
        </ul>
      </div>

      <div class="card-x">
        <div class="mb-1 flex items-center justify-between gap-2">
          <h2 class="h2-x">Customer sign-in</h2>
          <span class="tag soon">Waiting on Agworld</span>
        </div>
        <p class="muted text-sm">
          A key can only read. Signing in as the customer is what lets us create
          actuals, be told when a job changes and show panels inside Agworld.
          The customer's yes is the last step: Agworld has to set AgSKAN up as
          an app first.
        </p>

        <p class="label-x mt-4">1. We send Agworld</p>
        <dl class="mt-1 space-y-1 text-sm">
          <div class="flex flex-wrap gap-x-2">
            <dt class="muted">Sign-in return address</dt>
            <dd class="break-all font-mono text-xs">{site}{SIGN_IN_PATH}</dd>
          </div>
          <div class="flex flex-wrap gap-x-2">
            <dt class="muted">Sign-out address</dt>
            <dd class="break-all font-mono text-xs">{site}{SIGN_OUT_PATH}</dd>
          </div>
          <div class="flex flex-wrap gap-x-2">
            <dt class="muted">Access we ask for</dt>
            <dd class="font-mono text-xs">{SCOPES.join(" ")}</dd>
          </div>
        </dl>
        <p class="faint mt-1 text-xs">
          Ask them to put the app on their write list for actuals as well:
          without it a signed-in call is still refused.
        </p>

        <p class="label-x mt-4">2. Agworld sends back</p>
        <p class="muted mt-1 text-sm">
          An app ID, an app secret and their sign-in address.
        </p>

        <p class="label-x mt-4">3. We build</p>
        <p class="muted mt-1 text-sm">
          A sign-in button here and a small server piece that keeps the secret
          and the customer's token out of the browser. The customer signs in
          once and approves.
        </p>

        <p class="muted mt-4 text-sm">
          Until then, <strong>Send to Agworld</strong> shows exactly what we would
          send. Prescriptions stay off either way: that one is the customer's Agworld
          plan.
        </p>
      </div>
    </section>
  {/if}
</div>

<style>
  .picked {
    border-color: #17a34a;
  }
</style>
