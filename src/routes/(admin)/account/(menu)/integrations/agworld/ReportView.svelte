<script lang="ts">
  import { onMount } from "svelte"
  // The record as a one-page report from AgSKAN's side. Needs nothing from
  // Agworld: it can be printed, saved as a PDF, or attached to a job by hand.
  import type { AgskanRecord, FieldLink } from "$lib/agworld/handover"
  import {
    avgSpeedKmh,
    lineTotalFor,
    widthText,
    workName,
    workRateHaPerHour,
  } from "$lib/agworld/handover"
  import type { JobFull } from "$lib/agworld/jobs"
  import type { Picture } from "$lib/agworld/coverage"
  import {
    fmtDate,
    fmtDateTime,
    fmtDuration,
    fmtTime,
    num,
    qty,
  } from "$lib/agworld/format"

  export let record: AgskanRecord
  export let link: FieldLink | null
  export let job: JobFull | null
  export let picture: Picture | null
  export let customer = ""

  let el: HTMLDivElement

  $: speed = avgSpeedKmh(record)
  $: rate = workRateHaPerHour(record)
  $: share = record.areaHa && link?.areaHa ? record.areaHa / link.areaHa : null

  // Plain class names and one stylesheet string, so the same markup prints
  // correctly in a window of its own.
  const CSS = `
  body{margin:0}
  .agskan-report{font-family:Inter,system-ui,Arial,sans-serif;color:#111827;background:#fff;padding:28px;max-width:820px;margin:0 auto;font-size:13px;line-height:1.45}
  .agskan-report h1{font-size:20px;margin:0;font-weight:700}
  .agskan-report h2{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#6b7280;margin:22px 0 6px;font-weight:700}
  .agskan-report .top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #17a34a;padding-bottom:12px}
  .agskan-report .brand{font-weight:800;color:#17a34a;font-size:15px;text-align:right}
  .agskan-report .sub{color:#6b7280;font-size:12px}
  .agskan-report .grid{display:grid;grid-template-columns:1.1fr 1fr;gap:20px;margin-top:16px}
  .agskan-report .facts{display:grid;grid-template-columns:1fr 1fr;gap:10px 16px}
  .agskan-report .facts div span{display:block;color:#6b7280;font-size:11px}
  .agskan-report .facts div b{font-size:14px}
  .agskan-report .big b{font-size:22px}
  .agskan-report svg{width:100%;height:auto;border:1px solid #e5e7eb;border-radius:8px;background:#f9fafb}
  .agskan-report table{width:100%;border-collapse:collapse}
  .agskan-report th{text-align:left;font-size:11px;color:#6b7280;font-weight:600;padding:5px 8px;border-bottom:1px solid #d1d5db}
  .agskan-report td{padding:5px 8px;border-bottom:1px solid #f0f0f0}
  .agskan-report .r{text-align:right}
  .agskan-report .foot{margin-top:24px;color:#9ca3af;font-size:11px;border-top:1px solid #e5e7eb;padding-top:8px}
  @media print{.agskan-report{padding:0}}
  `

  // Added as an element, not as markup: the build would mistake a style tag
  // written out in a string for this component's own style block.
  function addCss(doc: Document) {
    if (doc.getElementById("agskan-report-css")) return
    const tag = doc.createElement("style")
    tag.id = "agskan-report-css"
    tag.textContent = CSS
    doc.head.appendChild(tag)
  }
  onMount(() => addCss(document))

  /** Open the report alone in a new window and bring up the print dialog. */
  export function print() {
    const w = window.open("", "_blank", "width=900,height=1100")
    if (!w) return false
    const title = `AgSKAN record - ${record.fieldName ?? link?.name ?? "field"} - ${fmtDate(record.startTime)}`
    w.document.write(
      `<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/</g, "&lt;")}</title></head><body>${el.outerHTML}</body></html>`,
    )
    w.document.close()
    addCss(w.document)
    w.focus()
    setTimeout(() => w.print(), 250)
    return true
  }
</script>

<div class="agskan-report" bind:this={el}>
  <div class="top">
    <div>
      <h1>{job?.row.name ?? `${workName(record)} record`}</h1>
      <div class="sub">
        {record.fieldName ?? link?.name ?? "Field"}{link?.farmName
          ? `, ${link.farmName}`
          : ""} · {fmtDate(record.startTime)}
        {#if customer}
          · {customer}{/if}
      </div>
    </div>
    <div class="brand">
      AgSKAN
      <div class="sub" style="font-weight:400">Field work record</div>
    </div>
  </div>

  <div class="grid">
    <div>
      <div class="facts">
        <div class="big">
          <span>Area covered</span><b
            >{record.areaHa !== null ? `${num(record.areaHa, 2)} ha` : "–"}</b
          >
        </div>
        <div class="big">
          <span>Share of field</span><b
            >{share !== null ? `${Math.round(share * 100)}%` : "–"}</b
          >
        </div>
        <div><span>Started</span><b>{fmtDateTime(record.startTime)}</b></div>
        <div>
          <span>Finished</span><b
            >{record.endTime ? fmtDateTime(record.endTime) : "Still running"}</b
          >
        </div>
        <div>
          <span>Working time</span><b>{fmtDuration(record.durationSeconds)}</b>
        </div>
        <div>
          <span>Field area</span><b
            >{link?.areaHa ? `${num(link.areaHa, 2)} ha` : "–"}</b
          >
        </div>
        <div><span>Operator</span><b>{record.operatorName ?? "–"}</b></div>
        <div><span>Machine</span><b>{record.machine ?? "–"}</b></div>
        <div><span>Working width</span><b>{widthText(record) ?? "–"}</b></div>
        <div>
          <span>Distance</span><b
            >{record.distanceKm !== null
              ? `${num(record.distanceKm, 1)} km`
              : "–"}</b
          >
        </div>
        <div>
          <span>Average speed</span><b
            >{speed ? `${num(speed, 1)} km/h` : "–"}</b
          >
        </div>
        <div>
          <span>Work rate</span><b>{rate ? `${num(rate, 1)} ha/h` : "–"}</b>
        </div>
      </div>
    </div>
    <div>
      {#if picture}
        <svg
          viewBox="0 0 {picture.width} {picture.height}"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-label="Coverage map"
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
            stroke="#111827"
            stroke-width="1.5"
          />
        </svg>
        <div class="sub" style="margin-top:4px">
          Green is ground covered at the machine's working width.
        </div>
      {:else}
        <div class="sub">No trail shape for this record.</div>
      {/if}
    </div>
  </div>

  {#if job}
    <h2>Agworld job</h2>
    <table>
      <tbody>
        <tr
          ><td>{job.row.name}</td><td class="r">No. {job.row.number ?? "–"}</td
          ></tr
        >
      </tbody>
    </table>
    {#if job.lines.length}
      <h2>Inputs, for the area covered</h2>
      <table>
        <thead
          ><tr
            ><th>Input</th><th class="r">Rate</th><th class="r"
              >Used on {record.areaHa !== null ? num(record.areaHa, 1) : "–"} ha</th
            ></tr
          ></thead
        >
        <tbody>
          {#each job.lines as line (line.id)}
            <tr
              ><td>{line.name}</td><td class="r">{qty(line.rate, 3)}</td><td
                class="r">{lineTotalFor(line, record.areaHa)}</td
              ></tr
            >
          {/each}
        </tbody>
      </table>
    {/if}
  {/if}

  {#if record.intervals.length}
    <h2>Time in the field</h2>
    <table>
      <thead
        ><tr
          ><th>Date</th><th>In</th><th>Out</th><th class="r">Time</th><th
            class="r">Area</th
          ></tr
        ></thead
      >
      <tbody>
        {#each record.intervals as iv, i (i)}
          <tr>
            <td>{fmtDate(iv.entry_time)}</td>
            <td>{fmtTime(iv.entry_time)}</td>
            <td>{fmtTime(iv.exit_time)}</td>
            <td class="r"
              >{fmtDuration(
                iv.duration_seconds ??
                  (new Date(iv.exit_time).getTime() -
                    new Date(iv.entry_time).getTime()) /
                    1000,
              )}</td
            >
            <td class="r"
              >{iv.area_hectares !== undefined && iv.area_hectares !== null
                ? `${num(iv.area_hectares, 2)} ha`
                : "–"}</td
            >
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}

  <div class="foot">
    Recorded by AgSKAN from the machine's GPS trail. Area is the ground covered
    inside the field boundary at the working width. Record {record.id}.
  </div>
</div>
