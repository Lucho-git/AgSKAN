<script lang="ts">
  // One Agworld job on one sheet: where, what, who, cost, and the chain it
  // belongs to (plan → work order → actual).
  import { createEventDispatcher } from "svelte"
  import Icon from "@iconify/svelte"
  import type { AgworldAccount } from "$lib/api/agworldApi"
  import { agGet, growerPath } from "$lib/agworld/client"
  import { loadJob, type JobFull, type JobRow } from "$lib/agworld/jobs"
  import {
    CLOSE_AT,
    JOB_KINDS,
    STATUS,
    cost,
    fmtDate,
    fmtDateTime,
    isDateOnly,
    num,
    qty,
    scalar,
  } from "$lib/agworld/format"

  export let account: AgworldAccount
  export let id: string
  /** Hide the "Use in Send to Agworld" button (the Send screen embeds this sheet). */
  export let compact = false

  const dispatch = createEventDispatcher<{
    open: string
    send: string
    close: void
  }>()

  let job: JobFull | null = null
  let state: "wait" | "ok" | "fail" = "wait"
  let showRaw = false
  /** Hectares recorded by each actual against this job. */
  let childArea: Record<string, number | null> = {}
  let loadedFor = ""

  $: if (id && loadedFor !== id) load(id)

  async function load(jobId: string) {
    loadedFor = jobId
    state = "wait"
    job = null
    showRaw = false
    childArea = {}
    const full = await loadJob(account, jobId)
    if (loadedFor !== jobId) return
    job = full
    state = full ? "ok" : "fail"
    if (full) loadChildAreas(full, jobId)
  }

  async function loadChildAreas(full: JobFull, jobId: string) {
    for (const child of full.children) {
      const areas = await Promise.all(
        child.fieldIds.map((f) =>
          agGet(account, growerPath(account, `/activity-fields/${f}`)),
        ),
      )
      if (loadedFor !== jobId) return
      const sum = areas.reduce(
        (s, r) =>
          s + (r.ok ? (scalar(r.json?.data?.attributes?.area) ?? 0) : 0),
        0,
      )
      childArea = { ...childArea, [child.id]: sum || null }
    }
  }

  $: planArea = job
    ? (scalar(job.area) ?? job.fields.reduce((s, f) => s + (f.area ?? 0), 0))
    : 0
  $: doneArea = Object.values(childArea).reduce<number>(
    (s, x) => s + (x ?? 0),
    0,
  )
  $: share = planArea && doneArea ? doneArea / planArea : null
  $: status = job ? STATUS[job.row.status] : null

  const LINE_LABEL = {
    product: "Product",
    seeding: "Seed",
    operation: "Operation",
  }

  function when(row: JobRow): string {
    return row.kind === "actual"
      ? fmtDate(row.completedAt)
      : `due ${fmtDate(row.dueAt)}`
  }
</script>

{#if state === "wait"}
  <div class="py-10 text-center">
    <span class="loading loading-spinner loading-sm"></span>
    <p class="muted mt-2 text-xs">Reading the job and each of its lines…</p>
  </div>
{:else if state === "fail" || !job}
  <p class="muted py-6 text-center text-sm">
    Could not read this job from Agworld.
  </p>
{:else}
  <div class="flex items-start justify-between gap-3">
    <div class="min-w-0">
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="tag">{JOB_KINDS[job.row.kind].label}</span>
        {#if status}<span class="tag {status.tone}" title={status.meaning}
            >{status.label}</span
          >{/if}
        {#each job.row.tags as t (t)}<span class="tag">{t}</span>{/each}
      </div>
      <h2 class="mt-1.5 text-lg font-bold leading-tight">{job.row.name}</h2>
      <p class="faint text-xs">No. {job.row.number ?? "–"} · {job.row.id}</p>
    </div>
    {#if !compact}
      <button
        class="btn btn-ghost btn-xs"
        on:click={() => dispatch("close")}
        aria-label="Close"
      >
        <Icon icon="solar:close-circle-bold" width="18" height="18" />
      </button>
    {/if}
  </div>

  <!-- The chain -->
  {#if job.parent || job.children.length || job.row.kind !== "actual"}
    <div class="chain mt-3">
      {#if job.parent}
        <button
          class="chain-step"
          on:click={() => job?.parent && dispatch("open", job.parent.id)}
        >
          <span class="label-x">Came from</span>
          <span class="font-semibold"
            >{JOB_KINDS[job.parent.kind].label}: {job.parent.name}</span
          >
          <span class="muted text-xs"
            >{STATUS[job.parent.status]?.label ?? ""} · {when(job.parent)}</span
          >
        </button>
      {/if}
      {#if job.row.kind !== "actual"}
        <div class="chain-step static">
          <span class="label-x">Recorded against it</span>
          {#if job.children.length === 0}
            <span class="muted text-sm">Nothing yet</span>
          {:else}
            {#each job.children as child (child.id)}
              <button class="child" on:click={() => dispatch("open", child.id)}>
                <span class="font-semibold">{fmtDate(child.completedAt)}</span>
                <span class="muted">
                  {childArea[child.id]
                    ? `${num(childArea[child.id], 2)} ha`
                    : "…"}
                  {isDateOnly(child.startedAt, child.completedAt)
                    ? "· date only"
                    : "· timed"}
                </span>
              </button>
            {/each}
            {#if share !== null}
              <div class="mt-1.5">
                <div class="bar">
                  <span
                    style="width:{Math.min(100, share * 100)}%"
                    class:full={share >= CLOSE_AT}
                  ></span>
                </div>
                <p class="muted mt-1 text-xs">
                  {num(doneArea, 1)} of {num(planArea, 1)} ha ({Math.round(
                    share * 100,
                  )}%).
                  {share >= CLOSE_AT
                    ? "At 95% or more, so Agworld closed it."
                    : "Under 95%, so Agworld will not close it by itself."}
                </p>
              </div>
            {/if}
          {/if}
        </div>
      {/if}
    </div>
  {/if}

  <dl class="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
    {#if job.row.kind === "actual"}
      <div>
        <dt class="label-x">Started</dt>
        <dd class="text-sm font-semibold">
          {isDateOnly(job.row.startedAt, job.row.completedAt)
            ? fmtDate(job.row.startedAt)
            : fmtDateTime(job.row.startedAt)}
        </dd>
      </div>
      <div>
        <dt class="label-x">Finished</dt>
        <dd class="text-sm font-semibold">
          {isDateOnly(job.row.startedAt, job.row.completedAt)
            ? "Date only"
            : fmtDateTime(job.row.completedAt)}
        </dd>
      </div>
    {:else}
      <div>
        <dt class="label-x">Due</dt>
        <dd class="text-sm font-semibold">{fmtDate(job.row.dueAt)}</dd>
      </div>
      <div>
        <dt class="label-x">Created</dt>
        <dd class="text-sm font-semibold">{fmtDateTime(job.row.createdAt)}</dd>
      </div>
    {/if}
    <div>
      <dt class="label-x">Area</dt>
      <dd class="text-sm font-semibold">{qty(job.area)}</dd>
    </div>
    <div>
      <dt class="label-x">Cost</dt>
      <dd class="text-sm font-semibold">
        {cost(job.row.totalCost)}
        {#if scalar(job.row.costPerArea)}<span class="muted font-normal"
            >· {qty(job.row.costPerArea)}</span
          >{/if}
      </dd>
    </div>
  </dl>

  <h3 class="label-x mt-5">Fields</h3>
  <table class="tbl mt-1">
    <thead
      ><tr
        ><th>Field</th><th class="r">Area on this job</th><th class="r"
          >Share of field</th
        ></tr
      ></thead
    >
    <tbody>
      {#each job.fields as f (f.id)}
        <tr>
          <td class="font-semibold">{f.name}</td>
          <td class="r">{f.area !== null ? `${num(f.area, 2)} ha` : "–"}</td>
          <td class="r"
            >{f.areaRatio !== null
              ? `${Math.round(f.areaRatio * 100)}%`
              : "–"}</td
          >
        </tr>
      {:else}
        <tr><td colspan="3" class="muted">No field on this job</td></tr>
      {/each}
    </tbody>
  </table>

  <h3 class="label-x mt-5">What goes on</h3>
  <div class="overflow-x-auto">
    <table class="tbl mt-1">
      <thead>
        <tr
          ><th>Input</th><th class="r">Rate</th><th class="r">Total</th><th
            class="r">Unit cost</th
          ><th class="r">Cost</th></tr
        >
      </thead>
      <tbody>
        {#each job.lines as line (line.id)}
          <tr>
            <td>
              <span class="font-semibold">{line.name}</span>
              <span class="faint ml-1 text-xs">{LINE_LABEL[line.kind]}</span>
            </td>
            <td class="r">{qty(line.rate, 3)}</td>
            <td class="r">{qty(line.total, 1)}</td>
            <td class="r">{cost(line.unitCost, 3)}</td>
            <td class="r">{cost(line.totalCost)}</td>
          </tr>
        {:else}
          <tr
            ><td colspan="5" class="muted"
              >No products, seed or operations on this job</td
            ></tr
          >
        {/each}
      </tbody>
    </table>
  </div>
  {#if job.missing > 0}
    <p class="mt-1 text-xs text-amber-600">
      {job.missing} line(s) could not be read just now.
    </p>
  {/if}

  <div class="mt-5 grid gap-5 sm:grid-cols-2">
    <div>
      <h3 class="label-x">Spray set-up</h3>
      {#if job.spray.length}
        <dl class="mt-1 text-sm">
          {#each job.spray as s (s.label)}
            <div class="flex justify-between py-0.5">
              <dt class="muted">{s.label}</dt>
              <dd class="font-medium">{qty(s.value)}</dd>
            </div>
          {/each}
        </dl>
      {:else}
        <p class="muted mt-1 text-sm">None recorded</p>
      {/if}
    </div>
    <div>
      <h3 class="label-x">People and machine</h3>
      <dl class="mt-1 text-sm">
        <div class="flex justify-between py-0.5">
          <dt class="muted">Operator</dt>
          <dd class="font-medium">
            {job.operators.map((o) => o.name).join(", ") || "None recorded"}
          </dd>
        </div>
        <div class="flex justify-between py-0.5">
          <dt class="muted">Machine</dt>
          <dd class="font-medium">
            {job.assets.map((o) => o.name).join(", ") || "None recorded"}
          </dd>
        </div>
      </dl>
    </div>
    {#if job.costs.length}
      <div>
        <h3 class="label-x">Cost split</h3>
        <dl class="mt-1 text-sm">
          {#each job.costs as c (c.label)}
            <div class="flex justify-between py-0.5">
              <dt class="muted">{c.label}</dt>
              <dd class="font-medium">{qty(c.value)}</dd>
            </div>
          {/each}
        </dl>
      </div>
    {/if}
    <div>
      <h3 class="label-x">Weather</h3>
      {#each job.weather as w (w.id)}
        <p class="mt-1 text-sm">
          {fmtDateTime(w.attributes?.observed_at)}: {qty(
            w.attributes?.temperature,
            1,
          )}, wind {qty(w.attributes?.wind_speed, 0)}, Delta T {qty(
            w.attributes?.delta_t,
            1,
          )}, humidity {qty(w.attributes?.humidity, 0)}
        </p>
      {:else}
        <p class="muted mt-1 text-sm">None recorded</p>
      {/each}
    </div>
    {#if job.problems.length}
      <div>
        <h3 class="label-x">Aimed at</h3>
        <p class="mt-1 text-sm">
          {job.problems.map((p) => p.attributes?.name).join(", ")}
        </p>
      </div>
    {/if}
    {#if job.comments}
      <div class="sm:col-span-2">
        <h3 class="label-x">Comments</h3>
        <p class="mt-1 whitespace-pre-wrap text-sm">{job.comments}</p>
      </div>
    {/if}
  </div>

  <div class="mt-5 flex flex-wrap items-center gap-2">
    {#if !compact && job.row.kind !== "actual"}
      <button
        class="btn btn-primary btn-sm"
        on:click={() => job && dispatch("send", job.row.id)}
      >
        <Icon icon="solar:upload-square-bold" width="16" height="16" />
        Use in Send to Agworld
      </button>
    {/if}
    <label class="ml-auto flex cursor-pointer items-center gap-1.5 text-xs">
      <input type="checkbox" class="toggle toggle-xs" bind:checked={showRaw} />
      Show raw
    </label>
  </div>
  {#if showRaw}
    <pre class="raw mt-2">{JSON.stringify(
        {
          job: job.resource,
          fields: job.fields.map((f) => f.raw),
          lines: job.lines.map((l) => l.raw),
        },
        null,
        2,
      )}</pre>
  {/if}
{/if}

<style>
  .chain {
    display: grid;
    gap: 8px;
  }
  .chain-step {
    display: flex;
    flex-direction: column;
    gap: 2px;
    text-align: left;
    font-size: 13px;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid oklch(var(--b3));
    background: oklch(var(--b1));
  }
  button.chain-step:hover,
  .child:hover {
    border-color: #17a34a;
  }
  .child {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 13px;
    padding: 5px 8px;
    border-radius: 8px;
    border: 1px solid transparent;
    background: oklch(var(--b2));
    margin-top: 4px;
  }
  .bar {
    height: 6px;
    border-radius: 999px;
    background: oklch(var(--b3));
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: #d97706;
  }
  .bar span.full {
    background: #17a34a;
  }
</style>
