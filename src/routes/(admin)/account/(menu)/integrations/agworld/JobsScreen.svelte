<script lang="ts">
  // Screen 3: Agworld's jobs. "Open" is what a farmer could pick to do next;
  // "Done" is what has been recorded. A job opens as one sheet.
  import { createEventDispatcher, onMount } from "svelte"
  import Icon from "@iconify/svelte"
  import type { AgworldAccount } from "$lib/api/agworldApi"
  import { agGet, growerPath } from "$lib/agworld/client"
  import {
    jobFlavour,
    listJobs,
    loadSeasons,
    seasonFor,
    type JobRow,
    type Season,
  } from "$lib/agworld/jobs"
  import {
    JOB_KINDS,
    OPEN_STATUSES,
    STATUS,
    cost,
    fmtDate,
    isDateOnly,
    num,
    scalar,
    type JobKind,
  } from "$lib/agworld/format"
  import JobSheet from "./JobSheet.svelte"

  export let account: AgworldAccount
  /** A job another screen asked us to open. */
  export let openId: string | null = null

  const dispatch = createEventDispatcher<{ send: string }>()

  let view: "open" | "done" = "open"
  let kind: JobKind = "actual"
  let closedStatus = "closed_fully"
  let seasons: Season[] = []
  let seasonId = ""
  let search = ""

  let rows: JobRow[] = []
  let total: number | null = null
  let page = 1
  let loading = false
  let error = ""
  let selectedId: string | null = openId
  /** Field name and hectares for a job, read lazily for the rows on screen. */
  let fieldInfo: Record<string, { name: string; area: number | null }> = {}
  let newestActual: JobRow | null = null
  let ticket = 0

  let seenOpenId = openId
  $: if (openId !== seenOpenId) {
    seenOpenId = openId
    if (openId) selectedId = openId
  }

  onMount(async () => {
    seasons = await loadSeasons(account)
    reload()
  })

  function queryKey() {
    return [view, kind, closedStatus, seasonId, search].join("|")
  }

  async function reload() {
    const mine = ++ticket
    loading = true
    error = ""
    rows = []
    total = null
    page = 1
    const key = queryKey()
    if (view === "open") {
      const kinds: JobKind[] = ["plan", "work_order", "recommendation"]
      const lists = await Promise.all(
        kinds.flatMap((k) =>
          OPEN_STATUSES.map((status) =>
            listJobs(account, {
              kind: k,
              status,
              seasonId: seasonId || undefined,
              search: search || undefined,
              size: 100,
            }),
          ),
        ),
      )
      if (mine !== ticket || key !== queryKey()) return
      const failed = lists.find((l) => !l.ok)
      if (failed) error = failed.error ?? ""
      rows = lists
        .flatMap((l) => l.rows)
        .sort((a, b) => (a.dueAt ?? "").localeCompare(b.dueAt ?? ""))
      total = lists.reduce((s, l) => s + (l.total ?? l.rows.length), 0)
      if (!rows.length && !newestActual) {
        const latest = await listJobs(account, { kind: "actual", size: 1 })
        if (mine === ticket) newestActual = latest.rows[0] ?? null
      }
    } else {
      const r = await listJobs(account, {
        kind,
        status: kind === "actual" ? undefined : closedStatus,
        seasonId: seasonId || undefined,
        search: search || undefined,
        size: 25,
      })
      if (mine !== ticket || key !== queryKey()) return
      if (!r.ok) error = r.error ?? ""
      rows = r.rows
      total = r.total
    }
    loading = false
    fillFields(rows)
  }

  async function more() {
    if (loading || view !== "done") return
    loading = true
    page += 1
    const r = await listJobs(account, {
      kind,
      status: kind === "actual" ? undefined : closedStatus,
      seasonId: seasonId || undefined,
      search: search || undefined,
      size: 25,
      page,
    })
    loading = false
    if (!r.ok) {
      error = r.error ?? ""
      return
    }
    rows = [...rows, ...r.rows]
    fillFields(r.rows)
  }

  async function fillFields(list: JobRow[]) {
    const mine = ticket
    await Promise.all(
      list.map(async (row) => {
        const first = row.fieldIds[0]
        if (!first || fieldInfo[row.id]) return
        const r = await agGet(
          account,
          growerPath(account, `/activity-fields/${first}`),
        )
        if (mine !== ticket || !r.ok) return
        const a = r.json?.data?.attributes ?? {}
        fieldInfo = {
          ...fieldInfo,
          [row.id]: {
            name:
              a.name +
              (row.fieldIds.length > 1 ? ` +${row.fieldIds.length - 1}` : ""),
            area: scalar(a.area),
          },
        }
      }),
    )
  }

  function setView(v: "open" | "done") {
    view = v
    if (v === "done" && !seasonId) seasonId = seasonFor(seasons, null)?.id ?? ""
    if (v === "open") seasonId = ""
    reload()
  }

  let searchTimer: ReturnType<typeof setTimeout>
  function onSearch() {
    clearTimeout(searchTimer)
    searchTimer = setTimeout(reload, 400)
  }

  function rowDate(row: JobRow): string {
    if (row.kind === "actual") return fmtDate(row.completedAt)
    return fmtDate(row.dueAt)
  }
</script>

<div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,560px)]">
  <section class="card-x !p-0" class:hidden-narrow={!!selectedId}>
    <div class="flex flex-wrap items-center gap-2 p-3">
      <div class="join">
        <button
          class="btn join-item btn-sm"
          class:btn-primary={view === "open"}
          on:click={() => setView("open")}>Open</button
        >
        <button
          class="btn join-item btn-sm"
          class:btn-primary={view === "done"}
          on:click={() => setView("done")}>Done</button
        >
      </div>
      {#if view === "done"}
        <select
          class="select select-bordered select-sm"
          bind:value={kind}
          on:change={reload}
          aria-label="Kind of job"
        >
          {#each Object.entries(JOB_KINDS) as [k, def] (k)}
            <option value={k}>{def.plural}</option>
          {/each}
        </select>
        {#if kind !== "actual"}
          <select
            class="select select-bordered select-sm"
            bind:value={closedStatus}
            on:change={reload}
            aria-label="Status"
          >
            <option value="closed_fully">Done</option>
            <option value="closed_partially">Closed in part</option>
            <option value="closed_discarded">Discarded</option>
          </select>
        {/if}
      {/if}
      <select
        class="select select-bordered select-sm"
        bind:value={seasonId}
        on:change={reload}
        aria-label="Season"
      >
        <option value="">All seasons</option>
        {#each seasons as s (s.id)}
          <option value={s.id}>{s.name}</option>
        {/each}
      </select>
      <input
        class="input input-bordered input-sm min-w-0 flex-1"
        placeholder="Search by job name"
        bind:value={search}
        on:input={onSearch}
      />
    </div>

    <p class="muted px-4 pb-2 text-xs">
      {#if loading && !rows.length}
        Reading from Agworld…
      {:else if view === "open"}
        {rows.length} open job{rows.length === 1 ? "" : "s"}: to do or in
        progress, across plans, work orders and recommendations.
      {:else}
        Showing {rows.length} of {total !== null ? num(total, 0) : "?"}, newest
        first.
      {/if}
    </p>
    {#if error}<p class="px-4 pb-2 text-xs text-red-500">{error}</p>{/if}

    {#if !loading && rows.length === 0 && !error}
      <div class="px-4 pb-8 pt-4 text-center">
        <Icon
          icon="solar:clipboard-remove-bold-duotone"
          width="30"
          height="30"
          class="mx-auto opacity-40"
        />
        {#if view === "open"}
          <p class="mt-2 text-sm font-semibold">No open jobs in Agworld</p>
          <p class="muted mx-auto mt-1 max-w-sm text-xs">
            Every plan and work order here is closed.
            {#if newestActual}The newest recorded job is "{newestActual.name}"
              on {fmtDate(newestActual.completedAt)}.{/if}
            On this farm a plan is often created at the moment the job is recorded,
            so there is not always one waiting.
          </p>
        {:else}
          <p class="mt-2 text-sm font-semibold">Nothing matches</p>
        {/if}
      </div>
    {:else}
      <div class="overflow-x-auto">
        <table class="tbl">
          <thead>
            <tr>
              <th>Job</th>
              <th>Field</th>
              <th class="r">Area</th>
              <th
                >{view === "open"
                  ? "Due"
                  : kind === "actual"
                    ? "Done"
                    : "Due"}</th
              >
              <th>Status</th>
              <th class="r">Cost</th>
            </tr>
          </thead>
          <tbody>
            {#each rows as row (row.id)}
              <tr
                class="cursor-pointer hover:bg-base-300/40"
                class:sel={selectedId === row.id}
                on:click={() => (selectedId = row.id)}
              >
                <td>
                  <p class="font-semibold">{row.name}</p>
                  <p class="muted text-xs">
                    {JOB_KINDS[row.kind].label} · {jobFlavour(row)}
                    {#if row.kind === "actual"}
                      · {row.parentId
                        ? "from a " +
                          JOB_KINDS[
                            row.parentId.startsWith("PLN")
                              ? "plan"
                              : row.parentId.startsWith("WOR")
                                ? "work_order"
                                : "recommendation"
                          ].label.toLowerCase()
                        : "stand-alone"}
                    {/if}
                  </p>
                </td>
                <td>{fieldInfo[row.id]?.name ?? "…"}</td>
                <td class="r whitespace-nowrap"
                  >{fieldInfo[row.id]?.area
                    ? `${num(fieldInfo[row.id].area, 1)} ha`
                    : "…"}</td
                >
                <td class="whitespace-nowrap">
                  {rowDate(row)}
                  {#if row.kind === "actual" && !isDateOnly(row.startedAt, row.completedAt)}
                    <span
                      class="faint text-xs"
                      title="Has real start and finish times">timed</span
                    >
                  {/if}
                </td>
                <td>
                  <span class="tag {STATUS[row.status]?.tone ?? ''}"
                    >{STATUS[row.status]?.label ?? row.status}</span
                  >
                </td>
                <td class="r whitespace-nowrap">{cost(row.totalCost)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if view === "done" && total !== null && rows.length < total}
        <div class="p-3 text-center">
          <button
            class="btn btn-outline btn-sm"
            disabled={loading}
            on:click={more}
          >
            {loading ? "Reading…" : "Show 25 more"}
          </button>
        </div>
      {/if}
    {/if}
  </section>

  <aside
    class="card-x self-start xl:sticky xl:top-4"
    class:hidden-narrow={!selectedId}
  >
    {#if selectedId}
      <JobSheet
        {account}
        id={selectedId}
        on:close={() => (selectedId = null)}
        on:open={(e) => (selectedId = e.detail)}
        on:send={(e) => dispatch("send", e.detail)}
      />
    {:else}
      <div class="py-10 text-center">
        <Icon
          icon="solar:document-text-bold-duotone"
          width="28"
          height="28"
          class="mx-auto opacity-40"
        />
        <p class="muted mt-2 text-sm">Pick a job to see it in full.</p>
      </div>
    {/if}
  </aside>
</div>

<style>
  tr.sel td {
    background: rgb(23 163 74 / 0.08);
  }
  @media (max-width: 1279px) {
    .hidden-narrow {
      display: none;
    }
  }
</style>
