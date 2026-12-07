<script lang="ts">
  // One AgSKAN record, and every way it could reach Agworld: a check of what
  // lands where, our own report, and the exact bodies for Agworld's calls.
  // Nothing here sends anything.
  import { createEventDispatcher } from "svelte"
  import Icon from "@iconify/svelte"
  import { toast } from "svelte-sonner"
  import type { AgworldAccount } from "$lib/api/agworldApi"
  import {
    avgSpeedKmh,
    buildFrame,
    buildHandover,
    buildJobRecord,
    buildLayer,
    drawWidth,
    lineTotalFor,
    type AgskanRecord,
    type AgworldPerson,
    type AreaChoice,
    type FieldLink,
    type Fit,
  } from "$lib/agworld/handover"
  import type { JobFull, JobRow } from "$lib/agworld/jobs"
  import { centreOf, coveragePng, drawCoverage } from "$lib/agworld/coverage"
  import {
    JOB_KINDS,
    STATUS,
    fmtDate,
    fmtDateTime,
    fmtDuration,
    num,
    qty,
  } from "$lib/agworld/format"
  import ReportView from "./ReportView.svelte"

  export let account: AgworldAccount
  export let record: AgskanRecord
  export let link: FieldLink | null
  /** Agworld jobs on this field, nearest in date first. */
  export let candidates: JobRow[] = []
  export let candidatesLoading = false
  export let job: JobFull | null = null
  export let jobLoading = false
  export let users: AgworldPerson[] = []
  export let assets: AgworldPerson[] = []

  const dispatch = createEventDispatcher<{
    pickjob: string | null
    openjob: string
  }>()

  type Tab = "check" | "report" | "actual" | "frame" | "layer" | "record"
  const TABS: Array<{ id: Tab; label: string; needs: string }> = [
    { id: "check", label: "What lands where", needs: "" },
    { id: "report", label: "Report", needs: "Works today" },
    { id: "actual", label: "Actual", needs: "Needs write access" },
    { id: "frame", label: "Info card", needs: "Needs customer sign-in" },
    { id: "layer", label: "Coverage layer", needs: "Not tried yet" },
    { id: "record", label: "Plain record", needs: "For Agworld to map" },
  ]

  let tab: Tab = "check"
  let areaChoice: AreaChoice = "measured"
  let report: ReportView
  let png: string | null = null

  $: input = { record, link, job, areaChoice, users, assets }
  $: handover = buildHandover(input)
  $: picture = drawCoverage({
    boundary: link?.boundary ?? null,
    path: record.path,
    swathM: drawWidth(record),
    width: 640,
  })
  $: frame = buildFrame(input, centreOf(picture?.bounds ?? null))
  $: layer = buildLayer(input, picture?.bounds ?? null)
  $: plain = buildJobRecord(input)
  $: speed = avgSpeedKmh(record)
  $: whole = handover.area.planned ?? handover.area.field
  $: if (tab === "layer" && picture) coveragePng(picture).then((p) => (png = p))

  const FIT: Record<Fit, { label: string; tone: string }> = {
    exact: { label: "Fits", tone: "ok" },
    copied: { label: "Copied from job", tone: "ok" },
    comments: { label: "As text only", tone: "soon" },
    not_sent: { label: "Not sent", tone: "" },
    missing: { label: "Missing", tone: "no" },
  }

  async function copy(value: unknown) {
    try {
      await navigator.clipboard.writeText(
        typeof value === "string" ? value : JSON.stringify(value, null, 2),
      )
      toast.success("Copied")
    } catch {
      toast.error("Could not copy")
    }
  }

  function download(name: string, value: unknown) {
    const blob = new Blob([JSON.stringify(value, null, 2)], {
      type: "application/json",
    })
    const a = document.createElement("a")
    a.href = URL.createObjectURL(blob)
    a.download = name
    a.click()
    URL.revokeObjectURL(a.href)
  }

  function daysApart(row: JobRow): number {
    const d = row.kind === "actual" ? row.completedAt : row.dueAt
    if (!d) return 9999
    return Math.round(
      Math.abs(new Date(d).getTime() - new Date(record.startTime).getTime()) /
        86_400_000,
    )
  }
</script>

<!-- The record -->
<div class="card-x">
  <div class="grid gap-4 md:grid-cols-[minmax(0,1fr)_220px]">
    <div>
      <p class="label-x">AgSKAN record</p>
      <h2 class="text-lg font-bold leading-tight">
        {record.fieldName ?? link?.name ?? "Unknown field"}
        <span class="muted text-sm font-normal"
          >· {fmtDate(record.startTime)}</span
        >
      </h2>
      <dl class="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
        <div>
          <dt class="label-x">Area covered</dt>
          <dd class="font-semibold">
            {record.areaHa !== null ? `${num(record.areaHa, 2)} ha` : "–"}
          </dd>
        </div>
        <div>
          <dt class="label-x">Working time</dt>
          <dd class="font-semibold">{fmtDuration(record.durationSeconds)}</dd>
        </div>
        <div>
          <dt class="label-x">Operator</dt>
          <dd class="font-semibold">{record.operatorName ?? "–"}</dd>
        </div>
        <div>
          <dt class="label-x">Machine</dt>
          <dd class="font-semibold">
            {record.machine ?? "–"}{record.swathWidth
              ? `, ${num(record.swathWidth, 1)} m`
              : ""}
          </dd>
        </div>
        <div>
          <dt class="label-x">Average speed</dt>
          <dd class="font-semibold">{speed ? `${num(speed, 1)} km/h` : "–"}</dd>
        </div>
        <div>
          <dt class="label-x">Started</dt>
          <dd class="font-semibold">{fmtDateTime(record.startTime)}</dd>
        </div>
      </dl>
      <p class="muted mt-2 text-xs">
        {#if link}
          Agworld field: <strong>{link.name}</strong>{link.areaHa
            ? `, ${num(link.areaHa, 1)} ha`
            : ""}{link.cropType ? `, ${link.cropType}` : ""}
        {:else}
          Not matched to an Agworld field.
        {/if}
      </p>
    </div>
    <div>
      {#if picture && picture.trail}
        <svg
          viewBox="0 0 {picture.width} {picture.height}"
          class="cov"
          role="img"
          aria-label="Coverage"
        >
          <path
            d={picture.trail}
            fill="none"
            stroke="#17a34a"
            stroke-opacity="0.75"
            stroke-width={picture.stroke}
            stroke-linecap="round"
            stroke-linejoin="round"
          />
          <path
            d={picture.field}
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          />
        </svg>
      {:else if picture}
        <svg
          viewBox="0 0 {picture.width} {picture.height}"
          class="cov"
          role="img"
          aria-label="Field outline"
        >
          <path
            d={picture.field}
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          />
        </svg>
      {/if}
    </div>
  </div>
</div>

<!-- The Agworld job -->
<div class="card-x mt-3">
  <div class="flex flex-wrap items-baseline justify-between gap-2">
    <h2 class="h2-x">Which Agworld job was this?</h2>
    <p class="muted text-xs">Jobs on this field, nearest in date first.</p>
  </div>
  <div class="mt-2 grid gap-1.5">
    <button
      class="pick"
      class:on={!job && !jobLoading}
      on:click={() => dispatch("pickjob", null)}
    >
      <span class="font-semibold">No job: send as a stand-alone record</span>
      <span class="muted text-xs"
        >For work Agworld has no plan for, such as harvest.</span
      >
    </button>
    {#if candidatesLoading}
      <p class="muted py-2 text-xs">
        <span class="loading loading-spinner loading-xs"></span> Looking for jobs
        on this field…
      </p>
    {/if}
    {#each candidates as c (c.id)}
      <button
        class="pick"
        class:on={job?.row.id === c.id}
        on:click={() => dispatch("pickjob", c.id)}
      >
        <span class="flex flex-wrap items-center gap-1.5">
          <span class="font-semibold">{c.name}</span>
          <span class="tag">{JOB_KINDS[c.kind].label}</span>
          <span class="tag {STATUS[c.status]?.tone ?? ''}"
            >{STATUS[c.status]?.label ?? c.status}</span
          >
        </span>
        <span class="muted text-xs">
          {c.kind === "actual" ? "Done" : "Due"}
          {fmtDate(c.kind === "actual" ? c.completedAt : c.dueAt)} ·
          {daysApart(c) === 0
            ? "same day"
            : `${daysApart(c)} day${daysApart(c) === 1 ? "" : "s"} from this record`}
        </span>
      </button>
    {/each}
    {#if !candidatesLoading && candidates.length === 0}
      <p class="muted py-1 text-xs">
        {link
          ? "Agworld has no plan or work order on this field near this date."
          : "Match the field first to see its jobs."}
      </p>
    {/if}
  </div>
  {#if jobLoading}
    <p class="muted mt-2 text-xs">
      <span class="loading loading-spinner loading-xs"></span> Reading the job…
    </p>
  {:else if job}
    <p class="mt-2 text-xs">
      <button
        class="link"
        on:click={() => job && dispatch("openjob", job.row.id)}
        >Open this job in full</button
      >
    </p>
  {/if}
</div>

<!-- Area -->
{#if whole && record.areaHa}
  <div class="card-x mt-3">
    <h2 class="h2-x">Which area goes across?</h2>
    <div class="mt-2 grid gap-2 sm:grid-cols-2">
      <button
        class="pick"
        class:on={areaChoice === "measured"}
        on:click={() => (areaChoice = "measured")}
      >
        <span class="font-semibold">Measured: {num(record.areaHa, 2)} ha</span>
        <span class="muted text-xs"
          >What the machine covered. {Math.round(
            (record.areaHa / whole) * 100,
          )}% of {num(whole, 1)} ha.</span
        >
      </button>
      <button
        class="pick"
        class:on={areaChoice === "whole"}
        on:click={() => (areaChoice = "whole")}
      >
        <span class="font-semibold"
          >Whole {job ? "job" : "field"}: {num(whole, 2)} ha</span
        >
        <span class="muted text-xs"
          >Closes the plan. The measured figure goes in the comments.</span
        >
      </button>
    </div>
    {#if handover.planAfter !== "none"}
      <p class="mt-2 text-xs">
        After this the job would show
        <span class="tag {STATUS[handover.planAfter].tone}"
          >{STATUS[handover.planAfter].label}</span
        >
        in Agworld.
      </p>
    {/if}
  </div>
{/if}

<!-- Warnings -->
{#if handover.warnings.length}
  <ul class="mt-3 space-y-1.5">
    {#each handover.warnings as w, i (i)}
      <li class="warn {w.level}">
        <Icon
          icon={w.level === "stop"
            ? "solar:close-circle-bold"
            : w.level === "warn"
              ? "solar:danger-triangle-bold"
              : "solar:info-circle-bold"}
          width="16"
          height="16"
          class="mt-0.5 shrink-0"
        />
        <span>{w.text}</span>
      </li>
    {/each}
  </ul>
{/if}

<!-- The forms it can take -->
<div class="card-x mt-3 !p-0">
  <div class="tabrow">
    {#each TABS as t (t.id)}
      <button class:on={tab === t.id} on:click={() => (tab = t.id)}>
        <span>{t.label}</span>
        {#if t.needs}<small>{t.needs}</small>{/if}
      </button>
    {/each}
  </div>

  <div class="p-4">
    {#if tab === "check"}
      <div class="overflow-x-auto">
        <table class="tbl">
          <thead
            ><tr
              ><th>AgSKAN has</th><th>Value</th><th>Lands in Agworld as</th><th
                >Fit</th
              ></tr
            ></thead
          >
          <tbody>
            {#each handover.mapping as m (m.have)}
              <tr>
                <td class="font-semibold">{m.have}</td>
                <td>{m.value}</td>
                <td>
                  <code class="text-xs">{m.goesTo}</code>
                  {#if m.note}<p class="muted text-xs">{m.note}</p>{/if}
                </td>
                <td
                  ><span class="tag {FIT[m.fit].tone}">{FIT[m.fit].label}</span
                  ></td
                >
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if job?.lines.length}
        <h3 class="label-x mt-5">
          Inputs Agworld would work out for {num(handover.area.sent, 2)} ha
        </h3>
        <table class="tbl mt-1">
          <thead
            ><tr
              ><th>Input</th><th class="r">Rate</th><th class="r"
                >On the plan</th
              ><th class="r">For this area</th></tr
            ></thead
          >
          <tbody>
            {#each job.lines as line (line.id)}
              <tr>
                <td class="font-semibold">{line.name}</td>
                <td class="r">{qty(line.rate, 3)}</td>
                <td class="r">{qty(line.total, 1)}</td>
                <td class="r">{lineTotalFor(line, handover.area.sent)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
    {:else if tab === "report"}
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p class="muted text-xs">
          Made by AgSKAN alone. The farmer can keep it, or attach it to the job
          in Agworld by hand.
        </p>
        <button
          class="btn btn-primary btn-sm"
          on:click={() =>
            report?.print() || toast.error("Allow pop-ups to print")}
        >
          <Icon icon="solar:printer-bold" width="16" height="16" />
          Print or save as PDF
        </button>
      </div>
      <div class="paper">
        <ReportView
          bind:this={report}
          {record}
          {link}
          {job}
          {picture}
          customer={account.name}
        />
      </div>
    {:else if tab === "actual"}
      <p class="text-sm">
        <code>POST /api/v3/growers/{account.growerId}/actual-requests</code>
      </p>
      <p class="muted mt-1 text-xs">
        Agworld answers with a ticket, then creates the actual. Sending the same
        record again returns the same ticket, so there are no doubles.
      </p>
      <pre class="raw mt-3">{JSON.stringify(handover.body, null, 2)}</pre>
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <button
          class="btn btn-primary btn-sm"
          disabled
          title="Agworld has not switched on writing for AgSKAN yet"
        >
          <Icon icon="solar:upload-square-bold" width="16" height="16" />
          Send to Agworld
        </button>
        <button
          class="btn btn-outline btn-sm"
          on:click={() => copy(handover.body)}>Copy</button
        >
        <span class="muted text-xs">
          {handover.sendable
            ? "Ready, apart from write access."
            : "Not ready: see the warnings above."}
        </span>
      </div>
    {:else if tab === "frame"}
      <p class="muted text-xs">
        An info card Agworld shows at a place on the map. It holds text and a
        table, so it can carry everything an actual cannot: speed, machine,
        operator. <code>POST /api/frames</code>
      </p>
      <div class="mt-3 grid gap-4 lg:grid-cols-2">
        <div class="framecard">
          <p class="text-sm font-bold">{frame.data.attributes.name}</p>
          <p class="muted mt-1 text-xs">
            {frame.data.attributes.content[0].text}
          </p>
          <dl class="mt-2 text-sm">
            {#each frame.data.attributes.content[1].items as item (item.field)}
              <div
                class="flex justify-between gap-3 border-t border-base-300/60 py-1"
              >
                <dt class="muted">{item.field}</dt>
                <dd
                  class="font-semibold"
                  class:text-green-600={item.accent === "green"}
                >
                  {item.value}
                </dd>
              </div>
            {/each}
          </dl>
        </div>
        <div>
          <pre class="raw">{JSON.stringify(frame, null, 2)}</pre>
          <button
            class="btn btn-outline btn-sm mt-2"
            on:click={() => copy(frame)}>Copy</button
          >
        </div>
      </div>
    {:else if tab === "layer"}
      <p class="muted text-xs">
        The coverage as a picture laid over the field in Agworld, under
        "Machinery Data", with a legend.
        <code>POST /api/layers</code>
      </p>
      <div class="mt-3 grid gap-4 lg:grid-cols-2">
        <div>
          {#if png}
            <img
              src={png}
              alt="Coverage layer"
              class="w-full rounded-lg border border-base-300 bg-white"
            />
            <div class="mt-2 flex flex-wrap gap-3 text-xs">
              {#each layer.data.attributes.legend_data as l (l.label)}
                <span class="inline-flex items-center gap-1.5">
                  <i
                    class="inline-block h-3 w-3 rounded-sm"
                    style="background:{l.color}"
                  ></i>
                  {l.label}: {num(l.area_scalar, 1)} ha
                </span>
              {/each}
            </div>
          {:else}
            <p class="muted text-sm">
              No trail shape for this record, so there is no picture to send.
            </p>
          {/if}
        </div>
        <div>
          <pre class="raw">{JSON.stringify(layer, null, 2)}</pre>
          <button
            class="btn btn-outline btn-sm mt-2"
            on:click={() => copy(layer)}>Copy</button
          >
        </div>
      </div>
    {:else}
      <p class="muted text-xs">
        Everything AgSKAN holds for this record, in our own plain format, trail
        included. This is what we can give Agworld to map on their side.
      </p>
      <pre class="raw mt-3">{JSON.stringify(
          {
            ...plain,
            trail: record.path
              ? `<${record.path.type}, ${record.path.coordinates?.length ?? 0} points>`
              : plain.trail,
          },
          null,
          2,
        )}</pre>
      <div class="mt-2 flex gap-2">
        <button class="btn btn-outline btn-sm" on:click={() => copy(plain)}
          >Copy with trail</button
        >
        <button
          class="btn btn-outline btn-sm"
          on:click={() => download(`agskan-record-${record.id}.json`, plain)}
          >Download</button
        >
      </div>
    {/if}
  </div>
</div>

<style>
  .cov {
    width: 100%;
    height: auto;
    max-height: 220px;
    border-radius: 10px;
    background: oklch(var(--b1));
    border: 1px solid oklch(var(--b3));
  }
  .pick {
    display: flex;
    flex-direction: column;
    gap: 2px;
    text-align: left;
    font-size: 13px;
    padding: 9px 12px;
    border-radius: 10px;
    border: 1px solid oklch(var(--b3));
    background: oklch(var(--b1));
  }
  .pick:hover {
    border-color: oklch(var(--contrast-content) / 0.4);
  }
  .pick.on {
    border-color: #17a34a;
    box-shadow: inset 0 0 0 1px #17a34a;
  }
  .link {
    text-decoration: underline;
  }
  .warn {
    display: flex;
    gap: 8px;
    font-size: 13px;
    padding: 8px 12px;
    border-radius: 10px;
    background: oklch(var(--b2));
    border: 1px solid oklch(var(--b3));
  }
  .warn.stop {
    border-color: rgb(220 38 38 / 0.5);
    color: #dc2626;
  }
  .warn.warn {
    border-color: rgb(217 119 6 / 0.5);
  }
  .warn.warn :global(svg) {
    color: #d97706;
  }
  .tabrow {
    display: flex;
    overflow-x: auto;
    border-bottom: 1px solid oklch(var(--b3));
    scrollbar-width: none;
  }
  .tabrow button {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1px;
    padding: 9px 14px;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    color: oklch(var(--contrast-content) / 0.55);
    border-bottom: 2px solid transparent;
    margin-bottom: -1px;
  }
  .tabrow button small {
    font-size: 10px;
    font-weight: 500;
    opacity: 0.8;
  }
  .tabrow button.on {
    color: oklch(var(--contrast-content));
    border-bottom-color: #17a34a;
  }
  .paper {
    border: 1px solid oklch(var(--b3));
    border-radius: 10px;
    overflow: hidden;
    background: #fff;
  }
  .framecard {
    border-radius: 12px;
    padding: 14px;
    background: oklch(var(--b1));
    border: 1px solid oklch(var(--b3));
    align-self: start;
  }
</style>
