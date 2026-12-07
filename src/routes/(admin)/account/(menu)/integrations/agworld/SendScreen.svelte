<script lang="ts">
  // Screen 5: what AgSKAN can give Agworld. Pick one of our field records, see
  // which Agworld job it belongs to, and see it in every form Agworld could
  // take. A dry run: there is no send.
  import { createEventDispatcher, onMount } from "svelte"
  import Icon from "@iconify/svelte"
  import type { AgworldAccount } from "$lib/api/agworldApi"
  import { agGet, agListAll, growerPath, rel } from "$lib/agworld/client"
  import {
    groupRecords,
    likelyWork,
    loadAgskanRecords,
    loadFieldLinks,
    loadRecordPath,
    type AgskanRecords,
    type FieldLinks,
  } from "$lib/agworld/agskan"
  import type {
    AgskanRecord,
    AgworldPerson,
    FieldLink,
  } from "$lib/agworld/handover"
  import {
    listJobs,
    loadJob,
    loadSeasons,
    seasonFor,
    type JobFull,
    type JobRow,
    type Season,
  } from "$lib/agworld/jobs"
  import { boundaryForSeason } from "$lib/agworld/fields"
  import { fmtDate, num } from "$lib/agworld/format"
  import HandoverPanel from "./HandoverPanel.svelte"

  export let account: AgworldAccount
  /** A job handed over from the Jobs screen. */
  export let jobId: string | null = null

  const dispatch = createEventDispatcher<{ openjob: string }>()

  let loading = true
  let links: FieldLinks | null = null
  let recs: AgskanRecords | null = null
  let seasons: Season[] = []
  let users: AgworldPerson[] = []
  let assets: AgworldPerson[] = []

  /** Records joined into one job per field and kind of work. */
  let jobs: AgskanRecord[] = []
  /** Under this many hectares a record is a drive-through, not a job. */
  const TINY_HA = 1
  let showTiny = false
  let work = ""
  let search = ""
  let selected: AgskanRecord | null = null
  let link: FieldLink | null = null
  let candidates: JobRow[] = []
  let candidatesLoading = false
  let job: JobFull | null = null
  let jobLoading = false
  /** The job that came from the Jobs screen, kept so its field's records sort first. */
  let handed: JobFull | null = null
  /** True when we hold no record on the handed job's field. */
  let handedEmpty = false
  let ticket = 0

  onMount(async () => {
    const [l, s] = await Promise.all([
      loadFieldLinks(account),
      loadSeasons(account),
    ])
    links = l
    seasons = s
    recs = await loadAgskanRecords(account, l)
    jobs = groupRecords(recs.records)
    loading = false
    loadPeople()
    if (jobId) {
      handed = await loadJob(account, jobId)
      const boundary = handedBoundary(handed)
      const first = sorted(
        jobs.filter((r) => (r.areaHa ?? 0) >= TINY_HA),
        handed,
      )[0]
      // Open a record only if it is on the job's own field.
      if (first && boundary && recs.linkFor(first)?.boundaryId === boundary)
        pick(first, jobId)
      else handedEmpty = true
    }
  })

  /** Agworld users and machines, so an operator or machine of ours can be matched by name. */
  async function loadPeople() {
    const seen = new Map<string, string>()
    const me = await agGet(account, "/api/v3/users/me")
    if (me.ok) seen.set(me.json.data.id, me.json.data.attributes?.name ?? "")
    const ops = await agListAll(
      account,
      growerPath(account, "/activity-operator-users"),
      {},
      { maxPages: 2 },
    )
    for (const o of ops.rows) {
      const id = rel(o, "operator_user")
      if (id && o.attributes?.name) seen.set(id, o.attributes.name)
    }
    users = [...seen].map(([id, name]) => ({ id, name })).filter((u) => u.name)

    const org = me.ok ? rel(me.json.data, "organization") : null
    const company = me.ok ? rel(me.json.data, "company") : null
    if (org && company) {
      const list = await agGet(
        account,
        `/api/v3/organizations/${org}/companies/${company}/assets`,
        { "page[size]": 100 },
      )
      if (list.ok)
        assets = (list.json?.data ?? []).map((a: any) => ({
          id: a.id,
          name: a.attributes?.name ?? "",
        }))
    }
  }

  function handedBoundary(h: JobFull | null): string | null {
    return h?.fields[0]?.boundaryId ?? null
  }

  function sorted(list: AgskanRecord[], h: JobFull | null): AgskanRecord[] {
    const boundary = handedBoundary(h)
    if (!boundary || !recs) return list
    const due = new Date(
      h?.row.dueAt ?? h?.row.completedAt ?? Date.now(),
    ).getTime()
    const onField = (r: AgskanRecord) =>
      recs?.linkFor(r)?.boundaryId === boundary ? 0 : 1
    return [...list].sort(
      (a, b) =>
        onField(a) - onField(b) ||
        Math.abs(new Date(a.startTime).getTime() - due) -
          Math.abs(new Date(b.startTime).getTime() - due),
    )
  }

  $: real = jobs.filter((r) => showTiny || (r.areaHa ?? 0) >= TINY_HA)
  $: tinyCount =
    jobs.length - jobs.filter((r) => (r.areaHa ?? 0) >= TINY_HA).length
  $: workTypes = [...new Set(real.map((r) => likelyWork(r.vehicleType)))].sort()
  $: filtered = sorted(
    real.filter(
      (r) =>
        (!work || likelyWork(r.vehicleType) === work) &&
        (!search ||
          (r.fieldName ?? "").toLowerCase().includes(search.toLowerCase())),
    ),
    handed,
  )
  $: shownList = filtered.slice(0, 120)

  async function pick(record: AgskanRecord, preferJob: string | null = null) {
    const mine = ++ticket
    selected = record
    job = null
    candidates = []
    link = recs?.linkFor(record) ?? null

    // The trail shape, for the coverage picture.
    if (!record.path) {
      loadRecordPath(record).then((p) => {
        record.path = p
        if (mine === ticket) selected = record
      })
    }

    // A job must name the boundary for the record's own season.
    const season = seasonFor(seasons, record.startTime)
    if (
      link &&
      season &&
      link.productionYear &&
      season.year !== link.productionYear &&
      link.agworldFieldId
    ) {
      const other = await boundaryForSeason(
        account,
        link.agworldFieldId,
        season.id,
      )
      if (mine !== ticket) return
      link = { ...link, boundaryId: other, productionYear: season.year }
    }

    if (preferJob) pickJob(preferJob)
    if (!link?.boundaryId) return

    candidatesLoading = true
    const boundaryId = link.boundaryId
    const [plans, orders] = await Promise.all([
      listJobs(account, { kind: "plan", boundaryId, size: 100 }),
      listJobs(account, { kind: "work_order", boundaryId, size: 50 }),
    ])
    if (mine !== ticket) return
    const at = new Date(record.startTime).getTime()
    const gap = (r: JobRow) =>
      Math.abs(new Date(r.dueAt ?? r.createdAt ?? 0).getTime() - at)
    const open = (r: JobRow) =>
      r.status === "todo" || r.status === "in_progress" ? 0 : 1
    const DAY = 86_400_000
    candidates = [...plans.rows, ...orders.rows]
      .filter(
        (r) =>
          r.status !== "closed_discarded" &&
          (open(r) === 0 || gap(r) <= 21 * DAY),
      )
      .sort((a, b) => open(a) - open(b) || gap(a) - gap(b))
      .slice(0, 8)
    candidatesLoading = false
  }

  async function pickJob(id: string | null) {
    if (!id) {
      job = null
      jobLoading = false
      return
    }
    const mine = ticket
    jobLoading = true
    const full = await loadJob(account, id)
    if (mine !== ticket) return
    job = full
    jobLoading = false
  }
</script>

<div class="grid gap-4 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
  <section class="card-x self-start !p-0" class:hidden-narrow={!!selected}>
    <div class="p-3 pb-2">
      <h2 class="h2-x">AgSKAN field records</h2>
      <p class="muted text-xs">
        {#if loading}
          Reading…
        {:else if !recs?.records.length}
          No records for this customer's map yet.
        {:else if recs.source === "spray_records"}
          {real.length} jobs, joined from the {recs.records.length} most recent trail
          records on the linked map.
        {:else}
          {real.length} jobs, joined from {recs.records.length} records already matched
          to Agworld fields.
        {/if}
      </p>
      {#if tinyCount}
        <p class="faint text-xs">
          {showTiny ? "Showing" : "Hiding"}
          {tinyCount} under {TINY_HA} ha.
          <button class="link" on:click={() => (showTiny = !showTiny)}
            >{showTiny ? "Hide" : "Show"}</button
          >
        </p>
      {/if}
      {#if handed}
        <p class="mt-1 text-xs">
          <span class="tag open">For job</span>
          {handed.row.name}:
          {#if handedEmpty}
            AgSKAN has no record on {handed.fields[0]?.name ?? "its field"} yet.
            Pick any record to try it against this job.
          {:else}
            records on its field come first.
          {/if}
        </p>
      {/if}
      <div class="mt-2 flex gap-2">
        <select
          class="select select-bordered select-sm"
          bind:value={work}
          aria-label="Kind of work"
        >
          <option value="">All work</option>
          {#each workTypes as w (w)}<option value={w}>{w}</option>{/each}
        </select>
        <input
          class="input input-bordered input-sm min-w-0 flex-1"
          placeholder="Field name"
          bind:value={search}
        />
      </div>
    </div>
    <div class="list">
      {#each shownList as r (r.id)}
        <button
          class="rec"
          class:on={selected?.id === r.id}
          on:click={() => pick(r, handed?.row.id ?? null)}
        >
          <span class="flex items-baseline justify-between gap-2">
            <span class="truncate font-semibold"
              >{r.fieldName ?? "Unknown field"}</span
            >
            <span class="muted shrink-0 text-xs">{fmtDate(r.startTime)}</span>
          </span>
          <span class="muted flex items-baseline justify-between gap-2 text-xs">
            <span class="truncate"
              >{r.machine ?? "Machine"} · {r.operatorName ??
                "no operator"}{r.parts
                ? ` · ${r.parts.length} trails`
                : ""}</span
            >
            <span class="shrink-0"
              >{r.areaHa !== null ? `${num(r.areaHa, 1)} ha` : "–"}</span
            >
          </span>
        </button>
      {/each}
      {#if filtered.length > shownList.length}
        <p class="muted p-3 text-center text-xs">
          Showing the first {shownList.length} of {filtered.length}. Narrow it
          with the filters.
        </p>
      {/if}
    </div>
  </section>

  <section class:hidden-narrow={!selected}>
    {#if selected}
      <button
        class="btn btn-ghost btn-xs mb-2 xl:hidden"
        on:click={() => (selected = null)}
      >
        <Icon icon="solar:alt-arrow-left-bold" width="14" height="14" /> All records
      </button>
      <HandoverPanel
        {account}
        record={selected}
        {link}
        {candidates}
        {candidatesLoading}
        {job}
        {jobLoading}
        {users}
        {assets}
        on:pickjob={(e) => pickJob(e.detail)}
        on:openjob={(e) => dispatch("openjob", e.detail)}
      />
    {:else}
      <div class="card-x">
        <h2 class="h2-x">What AgSKAN can hand to Agworld</h2>
        <p class="muted mt-1 text-sm">
          Pick one of our field records on the left. You will see which Agworld
          job it belongs to, exactly what would land where, and the same record
          in each form Agworld could take.
        </p>
        <div class="mt-4 grid gap-3 sm:grid-cols-2">
          <div class="way">
            <p class="font-semibold">
              Report <span class="tag ok">Works today</span>
            </p>
            <p class="muted text-xs">
              A one-page record from our side: coverage map, area, times,
              operator, machine, speed. Print or PDF.
            </p>
          </div>
          <div class="way">
            <p class="font-semibold">
              Actual <span class="tag soon">Needs write access</span>
            </p>
            <p class="muted text-xs">
              The real thing: closes the farmer's plan with our start, finish
              and area. Agworld's v3 API.
            </p>
          </div>
          <div class="way">
            <p class="font-semibold">
              Info card <span class="tag soon">Needs customer sign-in</span>
            </p>
            <p class="muted text-xs">
              A card on Agworld's map holding what an actual cannot: speed,
              machine, operator. Their "frames".
            </p>
          </div>
          <div class="way">
            <p class="font-semibold">
              Coverage layer <span class="tag soon">Not tried yet</span>
            </p>
            <p class="muted text-xs">
              The trail as a picture over the field, with a covered-area legend.
              Their "layers".
            </p>
          </div>
        </div>
      </div>
    {/if}
  </section>
</div>

<style>
  .list {
    max-height: min(70vh, 760px);
    overflow: auto;
    border-top: 1px solid oklch(var(--b3));
  }
  .rec {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    text-align: left;
    font-size: 13px;
    padding: 9px 14px;
    border-bottom: 1px solid oklch(var(--b3) / 0.6);
  }
  .rec:hover {
    background: oklch(var(--b3) / 0.4);
  }
  .rec.on {
    background: rgb(23 163 74 / 0.1);
    box-shadow: inset 3px 0 0 #17a34a;
  }
  .way {
    padding: 12px;
    border-radius: 10px;
    background: oklch(var(--b1));
    border: 1px solid oklch(var(--b3));
  }
  @media (max-width: 1279px) {
    .hidden-narrow {
      display: none;
    }
  }
</style>
