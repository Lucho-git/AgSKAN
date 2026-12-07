<script lang="ts">
  // Screen 2: every kind of record Agworld gives us, how many this customer
  // has, and a readable example of each.
  import { onMount } from "svelte"
  import Icon from "@iconify/svelte"
  import type { AgworldAccount } from "$lib/api/agworldApi"
  import { agGet, growerPath } from "$lib/agworld/client"
  import {
    ACCESS_LABEL,
    KINDS,
    humanKey,
    type Kind,
  } from "$lib/agworld/catalog"
  import { ago, fmtDateTime, isQuantity, num, qty } from "$lib/agworld/format"

  export let account: AgworldAccount

  type Row = {
    kind: Kind
    state: "wait" | "ok" | "fail"
    count: number | null
    newest: string | null
    sampleId: string | null
    /** The list row itself: all we have when the single record cannot be read. */
    sampleRow: any
    note: string
  }

  let rows: Row[] = KINDS.map((kind) => ({
    kind,
    state: "wait",
    count: null,
    newest: null,
    sampleId: null,
    sampleRow: null,
    note: "",
  }))
  let open: Row | null = null
  let sample: any = null
  let sampleState: "idle" | "wait" | "ok" | "fail" = "idle"
  let sampleNote = ""
  let showRaw = false

  const GROUPS = [
    "Farm",
    "Jobs",
    "On each job",
    "People and machines",
    "Catalogues",
    "Other",
  ] as const

  const pathOf = (k: Kind) =>
    k.scope === "grower" ? growerPath(account, k.path) : k.path

  function patch(key: string, change: Partial<Row>) {
    rows = rows.map((r) => (r.kind.key === key ? { ...r, ...change } : r))
  }

  async function load(k: Kind) {
    const params: Record<string, string | number> = {}
    if (k.key === "users-me") {
      const r = await agGet(account, k.path)
      patch(
        k.key,
        r.ok
          ? {
              state: "ok",
              count: 1,
              sampleId: r.json?.data?.id ?? null,
              sampleRow: r.json?.data ?? null,
              newest: r.json?.data?.attributes?.updated_at ?? null,
            }
          : { state: "fail", note: r.error ?? "" },
      )
      return
    }
    if (k.access === "search") {
      params.q = k.search ?? ""
    } else if (k.api === "v3") {
      params["page[size]"] = 1
      params["stats[total]"] = "count"
      if (!k.noSort) params.sort = "-updated_at"
    } else {
      params["page[size]"] = 1
      if (k.key === "stock_item_events")
        params["filter[event_date][after]"] = "2026-01-01"
    }
    let r = await agGet(account, pathOf(k), params)
    if (!r.ok && r.status === 400 && params.sort) {
      // Not every list will sort by last change; ask again without it.
      delete params.sort
      r = await agGet(account, pathOf(k), params)
    }
    if (!r.ok) {
      patch(k.key, { state: "fail", note: r.error ?? "" })
      return
    }
    const data: any[] = Array.isArray(r.json?.data) ? r.json.data : []
    const first = data[0] ?? null
    const total =
      typeof r.total === "number"
        ? r.total
        : (r.json?.meta?.record_count ?? null)
    patch(k.key, {
      state: "ok",
      count: k.access === "search" ? null : (total ?? (data.length ? null : 0)),
      newest:
        k.access === "search" ? null : (first?.attributes?.updated_at ?? null),
      sampleId: first?.id ?? null,
      sampleRow: first,
      note: k.access === "search" ? `"${k.search}" finds ${data.length}` : "",
    })
  }

  onMount(() => {
    for (const k of KINDS) load(k)
  })

  let panel: HTMLElement

  async function show(row: Row) {
    open = row
    // On a narrow screen the example sits below the table: bring it into view.
    if (panel && window.innerWidth < 1280)
      panel.scrollIntoView({ behavior: "smooth", block: "start" })
    sample = null
    showRaw = false
    if (!row.sampleId) {
      sampleState = "fail"
      sampleNote =
        row.state === "fail" ? row.note : "This customer has none of these yet."
      return
    }
    sampleState = "wait"
    const k = row.kind
    // Lists are summaries; the single record has everything.
    const single =
      k.key === "users-me" ? k.path : `${pathOf(k)}/${row.sampleId}`
    const r = k.api === "v2" ? null : await agGet(account, single)
    if (open !== row) return
    if (r?.ok && r.json?.data) {
      sample = r.json.data
      sampleState = "ok"
    } else if (row.sampleRow) {
      sample = row.sampleRow
      sampleState = "ok"
    } else {
      sampleState = "fail"
      sampleNote = r?.error ?? "Could not read the example."
    }
  }

  function display(v: unknown): string {
    if (v === null || v === undefined || v === "") return "–"
    if (isQuantity(v)) return qty(v)
    if (typeof v === "boolean") return v ? "Yes" : "No"
    if (typeof v === "number") return num(v, 4)
    if (typeof v === "string") {
      if (/^\d{4}-\d\d-\d\dT/.test(v)) return fmtDateTime(v)
      return v.length > 140 ? v.slice(0, 140) + "…" : v
    }
    if (Array.isArray(v)) {
      if (!v.length) return "–"
      if (v.every((x) => typeof x === "string" || typeof x === "number"))
        return v.join(", ")
      return `${v.length} item${v.length > 1 ? "s" : ""}`
    }
    if (typeof v === "object") {
      const o = v as Record<string, unknown>
      if (o.type && o.coordinates) return `${o.type} shape`
      if (typeof o.name === "string") return o.name
      return Object.keys(o).length + " values"
    }
    return String(v)
  }

  function links(resource: any): Array<{ name: string; to: string }> {
    const out: Array<{ name: string; to: string }> = []
    for (const [name, value] of Object.entries<any>(
      resource?.relationships ?? {},
    )) {
      const d = value?.data
      if (Array.isArray(d)) {
        if (d.length)
          out.push({
            name: humanKey(name),
            to: `${d.length} ${String(d[0].type).replace(/-/g, " ")}`,
          })
      } else if (d) {
        out.push({
          name: humanKey(name),
          to: String(d.type).replace(/-/g, " "),
        })
      }
    }
    return out
  }

  $: readable = rows.filter((r) => r.state === "ok").length
  $: totalRecords = rows.reduce((s, r) => s + (r.count ?? 0), 0)
</script>

<div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
  <section class="card-x !p-0">
    <div class="flex flex-wrap items-baseline justify-between gap-2 p-4 pb-2">
      <h2 class="h2-x">What Agworld gives us for this customer</h2>
      <p class="muted text-xs">
        {readable} of {rows.length} kinds readable · {num(totalRecords, 0)} records
      </p>
    </div>
    <div class="overflow-x-auto">
      <table class="tbl">
        <thead>
          <tr>
            <th>Record</th>
            <th class="r">How many</th>
            <th>Last change</th>
            <th>We can</th>
            <th>API</th>
          </tr>
        </thead>
        {#each GROUPS as group (group)}
          <tbody>
            <tr><td colspan="5" class="group-row">{group}</td></tr>
            {#each rows.filter((r) => r.kind.group === group) as row (row.kind.key)}
              <tr
                class="cursor-pointer hover:bg-base-300/40"
                class:sel={open?.kind.key === row.kind.key}
                on:click={() => show(row)}
              >
                <td>
                  <p class="font-semibold">{row.kind.label}</p>
                  <p class="muted text-xs">{row.kind.what}</p>
                </td>
                <td class="r">
                  {#if row.state === "wait"}
                    <span class="loading loading-dots loading-xs"></span>
                  {:else if row.state === "fail"}
                    –
                  {:else if row.count !== null}
                    {num(row.count, 0)}
                  {:else}
                    <span class="muted text-xs">{row.note || "–"}</span>
                  {/if}
                </td>
                <td class="whitespace-nowrap text-xs"
                  >{row.newest ? ago(row.newest) : "–"}</td
                >
                <td>
                  {#if row.state === "fail"}
                    <span class="tag no" title={row.note}
                      >{ACCESS_LABEL[row.kind.access].tone === "no"
                        ? ACCESS_LABEL[row.kind.access].label
                        : "Not readable"}</span
                    >
                  {:else}
                    <span class="tag {ACCESS_LABEL[row.kind.access].tone}"
                      >{ACCESS_LABEL[row.kind.access].label}</span
                    >
                  {/if}
                </td>
                <td class="muted text-xs">{row.kind.api}</td>
              </tr>
            {/each}
          </tbody>
        {/each}
      </table>
    </div>
  </section>

  <aside class="card-x self-start xl:sticky xl:top-4" bind:this={panel}>
    {#if !open}
      <div class="py-8 text-center">
        <Icon
          icon="solar:cursor-bold-duotone"
          width="28"
          height="28"
          class="mx-auto opacity-40"
        />
        <p class="muted mt-2 text-sm">Pick a row to see a real example.</p>
      </div>
    {:else}
      <div class="flex items-start justify-between gap-2">
        <div>
          <h2 class="h2-x">{open.kind.label}</h2>
          <p class="muted text-xs">{open.kind.what}</p>
        </div>
        <button
          class="btn btn-ghost btn-xs"
          on:click={() => (open = null)}
          aria-label="Close"
        >
          <Icon icon="solar:close-circle-bold" width="16" height="16" />
        </button>
      </div>
      {#if open.kind.write}
        <p class="mt-2 text-xs">
          <span class="tag soon">Write</span>
          <code class="ml-1">{open.kind.write}</code>
        </p>
      {/if}

      {#if sampleState === "wait"}
        <p class="py-6 text-center">
          <span class="loading loading-spinner loading-sm"></span>
        </p>
      {:else if sampleState === "fail"}
        <p class="muted mt-4 text-sm">{sampleNote}</p>
      {:else if sample}
        <div class="mt-3 flex items-center justify-between">
          <p class="label-x">Newest record</p>
          <label class="flex cursor-pointer items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              class="toggle toggle-xs"
              bind:checked={showRaw}
            />
            Show raw
          </label>
        </div>
        {#if showRaw}
          <pre class="raw mt-2">{JSON.stringify(sample, null, 2)}</pre>
        {:else}
          <dl class="mt-2 divide-y divide-base-300/60 text-sm">
            {#each Object.entries(sample.attributes ?? {}) as [key, value] (key)}
              <div class="flex justify-between gap-3 py-1.5">
                <dt class="muted shrink-0">{humanKey(key)}</dt>
                <dd class="break-words text-right font-medium">
                  {display(value)}
                </dd>
              </div>
            {/each}
          </dl>
          {#if links(sample).length}
            <p class="label-x mt-4">Points to</p>
            <div class="mt-1 flex flex-wrap gap-1.5">
              {#each links(sample) as l (l.name)}
                <span class="tag">{l.name}: {l.to}</span>
              {/each}
            </div>
          {/if}
        {/if}
      {/if}
    {/if}
  </aside>
</div>

<style>
  .group-row {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding-top: 14px !important;
    color: oklch(var(--contrast-content) / 0.45);
    border-bottom-color: oklch(var(--b3)) !important;
  }
  tr.sel td {
    background: rgb(23 163 74 / 0.08);
  }
</style>
