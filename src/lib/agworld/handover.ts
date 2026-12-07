// src/lib/agworld/handover.ts
// What AgSKAN can hand to Agworld for one recorded job, in each of the forms
// Agworld could take it: an actual (v3), an info card (v2 frame), a coverage
// picture (v2 layer), or a plain record and report from our side.
//
// Everything here only builds values. Nothing in this file talks to Agworld.

import {
  CLOSE_AT,
  fmtDate,
  fmtDateTime,
  fmtDuration,
  num,
  scalar,
} from "./format"
import type { JobFull, JobLine } from "./jobs"
import { likelyWork } from "./records"

/** One AgSKAN field record: a machine's work in one field. */
export interface AgskanRecord {
  id: string
  source: "spray_records" | "agworld_records"
  trailId: string | null
  fieldId: string | null
  fieldName: string | null
  startTime: string
  endTime: string | null
  durationSeconds: number | null
  areaHa: number | null
  distanceKm: number | null
  operatorName: string | null
  vehicleType: string | null
  /** Readable machine name, e.g. "SP Boomspray". */
  machine: string | null
  swathWidth: number | null
  intervals: Array<{
    entry_time: string
    exit_time: string
    area_hectares?: number
    distance_km?: number
    duration_seconds?: number
  }>
  /** The trail inside the field, as GeoJSON. Loaded on demand. */
  path: any | null
  /** The separate records joined to make this one, when it is a joined job. */
  parts?: AgskanRecord[]
}

/** How one AgSKAN field lines up with Agworld's. */
export interface FieldLink {
  agskanFieldId: string | null
  agworldFieldId: string | null
  boundaryId: string | null
  name: string
  farmName: string | null
  areaHa: number | null
  productionYear: number | null
  cropType: string | null
  /** Agworld's boundary shape, GeoJSON. */
  boundary: any | null
}

export interface AgworldPerson {
  id: string
  name: string
}

export type Fit = "exact" | "copied" | "comments" | "not_sent" | "missing"

export interface MappingRow {
  /** What AgSKAN holds. */
  have: string
  value: string
  /** Where it lands in Agworld. */
  goesTo: string
  fit: Fit
  note?: string
}

export interface Warning {
  level: "stop" | "warn" | "info"
  text: string
}

export type AreaChoice = "measured" | "whole"

/**
 * The width to draw the trail at. A joined job from machines of different
 * widths has no single width, so the picture uses their average.
 */
export function drawWidth(record: AgskanRecord): number | null {
  if (record.swathWidth) return record.swathWidth
  const widths = (record.parts ?? [])
    .map((p) => p.swathWidth)
    .filter((w): w is number => !!w)
  return widths.length
    ? widths.reduce((a, b) => a + b, 0) / widths.length
    : null
}

/** "36 m", or "12 m and 15 m" for a joined job from machines of different widths. */
export function widthText(record: AgskanRecord): string | null {
  if (record.swathWidth) return `${num(record.swathWidth, 1)} m`
  const widths = [
    ...new Set(
      (record.parts ?? [])
        .map((p) => p.swathWidth)
        .filter((w): w is number => !!w),
    ),
  ].sort((a, b) => a - b)
  return widths.length
    ? widths.map((w) => `${num(w, 1)} m`).join(" and ")
    : null
}

/** What to call a record with no Agworld job: "Harvest", "Spraying", else the machine. */
export function workName(record: AgskanRecord): string {
  const work = likelyWork(record.vehicleType)
  return work === "Other" ? (record.machine ?? "Field work") : work
}

export function avgSpeedKmh(record: AgskanRecord): number | null {
  if (!record.distanceKm || !record.durationSeconds) return null
  return record.distanceKm / (record.durationSeconds / 3600)
}

export function workRateHaPerHour(record: AgskanRecord): number | null {
  if (!record.areaHa || !record.durationSeconds) return null
  return record.areaHa / (record.durationSeconds / 3600)
}

function same(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  return !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase()
}

/** An Agworld user or machine with the same name as ours, if there is one. */
export function matchByName<T extends AgworldPerson>(
  name: string | null,
  list: T[],
): T | null {
  if (!name) return null
  return (
    list.find((x) => same(x.name, name)) ??
    list.find((x) =>
      x.name.toLowerCase().includes(name.trim().toLowerCase()),
    ) ??
    null
  )
}

export interface HandoverInput {
  record: AgskanRecord
  link: FieldLink | null
  /** The Agworld job this work was for. Null sends a stand-alone actual. */
  job: JobFull | null
  areaChoice: AreaChoice
  users: AgworldPerson[]
  assets: AgworldPerson[]
}

export interface Handover {
  /** The body of `POST /api/v3/growers/{id}/actual-requests`. */
  body: any
  mapping: MappingRow[]
  warnings: Warning[]
  /** True when nothing would stop Agworld accepting it (apart from write access). */
  sendable: boolean
  area: {
    measured: number | null
    planned: number | null
    field: number | null
    sent: number | null
    share: number | null
  }
  comments: string
  /** What the plan would show afterwards, by Agworld's 95% rule. */
  planAfter: "closed_fully" | "in_progress" | "none"
}

export function buildComments(
  record: AgskanRecord,
  extra: string[] = [],
): string {
  const bits: string[] = ["Recorded by AgSKAN."]
  if (record.operatorName) bits.push(`Operator: ${record.operatorName}.`)
  if (record.machine) {
    bits.push(
      `Machine: ${record.machine}${record.swathWidth ? ` (${num(record.swathWidth, 1)} m)` : ""}.`,
    )
  }
  const speed = avgSpeedKmh(record)
  if (speed) bits.push(`Average speed: ${num(speed, 1)} km/h.`)
  if (record.distanceKm) bits.push(`Distance: ${num(record.distanceKm, 1)} km.`)
  if (record.intervals.length > 1)
    bits.push(`${record.intervals.length} visits to the field.`)
  if (record.parts && record.parts.length > 1)
    bits.push(`Joined from ${record.parts.length} AgSKAN trail records.`)
  return [...bits, ...extra].join(" ")
}

function lineInput(line: JobLine, sortOrder: number): any {
  const attributes: any = { sort_order: sortOrder }
  if (line.mixMethod) attributes.mix_method = line.mixMethod
  if (line.rate) attributes.application_rate = line.rate
  if (line.kind === "product") {
    return {
      type: "activity-product-applications",
      attributes,
      relationships: {
        product: { data: { type: "products", id: line.refId } },
      },
    }
  }
  if (line.kind === "seeding") {
    return {
      type: "activity-seedings",
      attributes,
      relationships: {
        crop_variety: { data: { type: "crop-varieties", id: line.refId } },
      },
    }
  }
  return {
    type: "activity-operations",
    attributes,
    relationships: {
      operation: { data: { type: "operations", id: line.refId } },
    },
  }
}

const PARENT_TYPE: Record<string, string> = {
  plan: "plans",
  work_order: "work-orders",
  recommendation: "recommendations",
}

export function buildHandover(input: HandoverInput): Handover {
  const { record, link, job, areaChoice, users, assets } = input
  const warnings: Warning[] = []
  const mapping: MappingRow[] = []

  const measured = record.areaHa
  const jobField = job
    ? (job.fields.find(
        (f) => f.boundaryId && f.boundaryId === link?.boundaryId,
      ) ??
      job.fields[0] ??
      null)
    : null
  const planned = jobField?.area ?? scalar(job?.area) ?? null
  const fieldArea = link?.areaHa ?? null
  const whole = planned ?? fieldArea
  const sent = areaChoice === "whole" ? whole : measured
  const base = planned ?? fieldArea
  const share = sent && base ? sent / base : null

  // --- The job it belongs to ---
  if (job) {
    mapping.push({
      have: "Job the operator picked",
      value: job.row.name,
      goesTo: "parent",
      fit: "exact",
      note: `${job.row.kind.replace("_", " ")} ${job.row.number ?? ""}`.trim(),
    })
  } else {
    mapping.push({
      have: "Job the operator picked",
      value: "None",
      goesTo: "parent",
      fit: "not_sent",
      note: "Goes in as a stand-alone actual",
    })
    warnings.push({
      level: "info",
      text: "No Agworld job picked. This would create a stand-alone actual with no products.",
    })
  }

  // --- Times ---
  mapping.push({
    have: "Start",
    value: fmtDateTime(record.startTime),
    goesTo: "started_at",
    fit: "exact",
  })
  if (record.endTime) {
    mapping.push({
      have: "Finish",
      value: fmtDateTime(record.endTime),
      goesTo: "completed_at",
      fit: "exact",
    })
  } else {
    mapping.push({
      have: "Finish",
      value: "Still running",
      goesTo: "completed_at",
      fit: "missing",
    })
    warnings.push({
      level: "stop",
      text: "This record has no finish time yet.",
    })
  }

  // --- Field ---
  const boundaryId = link?.boundaryId ?? null
  if (boundaryId) {
    mapping.push({
      have: "Field",
      value: record.fieldName ?? link?.name ?? "–",
      goesTo: "fields[].field_boundary",
      fit: "exact",
      note: `Matched to Agworld's ${link?.productionYear ?? ""} boundary for ${link?.name ?? "this field"}`.replace(
        "  ",
        " ",
      ),
    })
  } else {
    mapping.push({
      have: "Field",
      value: record.fieldName ?? "–",
      goesTo: "fields[].field_boundary",
      fit: "missing",
      note: "No Agworld boundary matched to this AgSKAN field",
    })
    warnings.push({
      level: "stop",
      text: "This field is not matched to an Agworld boundary. Match it on the Fields screen first.",
    })
  }
  if (job && jobField && boundaryId && jobField.boundaryId !== boundaryId) {
    warnings.push({
      level: "warn",
      text: `The job is for ${jobField.name}, but this record is in ${link?.name ?? "another field"}.`,
    })
  }

  // --- Area ---
  mapping.push({
    have: "Area covered",
    value: measured ? `${num(measured, 2)} ha` : "–",
    goesTo: "fields[].area",
    fit: measured ? "exact" : "missing",
    note:
      areaChoice === "whole" && whole
        ? `Sending the whole ${num(whole, 2)} ha instead; the measured figure goes in the comments`
        : "Agworld works out product totals and cost from this",
  })
  if (!sent) warnings.push({ level: "stop", text: "No area to send." })

  let planAfter: Handover["planAfter"] = "none"
  if (job && job.row.kind !== "actual" && sent && planned) {
    const already = job.children.length
    planAfter = sent / planned >= CLOSE_AT ? "closed_fully" : "in_progress"
    if (planAfter === "in_progress") {
      warnings.push({
        level: "warn",
        text: `${num(sent, 1)} of ${num(planned, 1)} ha is ${Math.round((sent / planned) * 100)}%. Under 95%, the job stays "In progress" in Agworld, and it cannot be closed through the API.`,
      })
    }
    if (already > 0) {
      warnings.push({
        level: "info",
        text: `This job already has ${already} actual${already > 1 ? "s" : ""} recorded against it.`,
      })
    }
  }
  if (measured && fieldArea && measured > fieldArea * 1.1) {
    warnings.push({
      level: "info",
      text: `Covered area (${num(measured, 1)} ha) is more than the field (${num(fieldArea, 1)} ha): overlap or more than one pass.`,
    })
  }

  // --- Inputs: copied from the job, because the API does not inherit them ---
  const lines = job?.lines ?? []
  const usable = lines.filter((l) => l.refId)
  if (job) {
    mapping.push({
      have: "Products and rates",
      value: lines.length
        ? `${lines.length} line${lines.length > 1 ? "s" : ""} from the job`
        : "None on the job",
      goesTo: "product_applications, seedings, operations",
      fit: lines.length ? "copied" : "not_sent",
      note: lines.length
        ? "Read from the job and sent again unchanged"
        : undefined,
    })
  }
  if (usable.length < lines.length) {
    warnings.push({
      level: "warn",
      text: `${lines.length - usable.length} input line(s) have no catalogue item and would be left out.`,
    })
  }
  if (usable.length > 25) {
    warnings.push({
      level: "stop",
      text: "Agworld accepts at most 25 input lines on one actual.",
    })
  }

  // --- People and machines ---
  const user = matchByName(record.operatorName, users)
  const asset = matchByName(record.machine, assets)
  const extra: string[] = []
  mapping.push({
    have: "Operator",
    value: record.operatorName ?? "–",
    goesTo: user ? "operator_users" : "comments",
    fit: !record.operatorName ? "missing" : user ? "exact" : "comments",
    note: user
      ? `Matches Agworld user ${user.name}`
      : record.operatorName
        ? "Not an Agworld user, so it can only go in as text"
        : undefined,
  })
  mapping.push({
    have: "Machine",
    value: record.machine ?? "–",
    goesTo: asset ? "assets" : "comments",
    fit: !record.machine ? "missing" : asset ? "exact" : "comments",
    note: asset
      ? `Matches Agworld machine ${asset.name}`
      : record.machine
        ? "Not set up as a machine in Agworld, so it can only go in as text"
        : undefined,
  })
  const speed = avgSpeedKmh(record)
  mapping.push({
    have: "Average speed",
    value: speed ? `${num(speed, 1)} km/h` : "–",
    goesTo: "comments",
    fit: speed ? "comments" : "missing",
    note: "Agworld has no place for speed on a job",
  })
  mapping.push({
    have: "Working width",
    value: widthText(record) ?? "–",
    goesTo: "comments",
    fit: widthText(record) ? "comments" : "missing",
  })
  mapping.push({
    have: "Trail path and coverage map",
    value: record.distanceKm ? `${num(record.distanceKm, 1)} km of trail` : "–",
    goesTo: "Not in an actual",
    fit: "not_sent",
    note: "Can go as a coverage picture (layer) or stay in our report",
  })
  mapping.push({
    have: "Visits to the field",
    value: record.intervals.length ? String(record.intervals.length) : "–",
    goesTo: "comments",
    fit: record.intervals.length ? "comments" : "missing",
    note: "An actual has one start and one finish",
  })
  mapping.push({
    have: "Weather",
    value: "–",
    goesTo: "Not accepted",
    fit: "not_sent",
    note: "The write call does not take weather",
  })

  if (areaChoice === "whole" && measured && whole) {
    extra.push(`Measured area: ${num(measured, 2)} ha of ${num(whole, 2)} ha.`)
  }
  const comments = buildComments(record, extra)

  // --- The body ---
  const name =
    job?.row.name ??
    `${workName(record)} - ${record.fieldName ?? link?.name ?? "field"}`
  const attributes: any = {
    name,
    started_at: record.startTime,
    completed_at: record.endTime ?? record.startTime,
    comments,
    tags: ["agskan"],
  }
  const a = job?.resource?.attributes ?? {}
  // Spray set-up carries across from the job. Optional values are left out, never sent as null.
  for (const key of [
    "total_application_rate",
    "tank_size",
    "nozzle_type",
    "droplet_size",
    "spray_band",
    "skip_row",
  ]) {
    const v = a[key]
    if (v !== null && v !== undefined && scalar(v) !== 0) attributes[key] = v
  }

  const relationships: any = {
    fields: {
      data: [
        {
          type: "activity-fields",
          attributes: {
            area: {
              scalar: sent ? Math.round(sent * 100) / 100 : 0,
              units: "ha",
            },
          },
          relationships: {
            field_boundary: {
              data: {
                type: "field-boundaries",
                id: boundaryId ?? "<no boundary matched>",
              },
            },
          },
        },
      ],
    },
  }
  if (job && PARENT_TYPE[job.row.kind]) {
    relationships.parent = {
      data: { type: PARENT_TYPE[job.row.kind], id: job.row.id },
    }
  }
  // sort_order runs 0, 1, 2… across every kind of input together.
  const groups: Record<string, any[]> = {
    product_applications: [],
    seedings: [],
    operations: [],
  }
  usable.forEach((line, i) => {
    const key =
      line.kind === "product"
        ? "product_applications"
        : line.kind === "seeding"
          ? "seedings"
          : "operations"
    groups[key].push(lineInput(line, i))
  })
  for (const [key, list] of Object.entries(groups)) {
    if (list.length) relationships[key] = { data: list }
  }
  if (user) {
    relationships.operator_users = {
      data: [
        {
          type: "activity-operator-users",
          relationships: {
            operator_user: { data: { type: "users", id: user.id } },
          },
        },
      ],
    }
  }
  if (asset) {
    relationships.assets = {
      data: [
        {
          type: "activity-assets",
          relationships: { asset: { data: { type: "assets", id: asset.id } } },
        },
      ],
    }
  }

  const body = {
    data: {
      type: "actual-requests",
      attributes: {
        // Our own record id: sending the same record twice returns the same ticket.
        idempotency_key: `agskan-${record.source === "spray_records" ? "record" : "agw-record"}-${record.id}${
          record.parts && record.parts.length > 1
            ? `-x${record.parts.length}`
            : ""
        }`,
        actual: { type: "actuals", attributes, relationships },
      },
    },
  }

  return {
    body,
    mapping,
    warnings,
    sendable: !warnings.some((w) => w.level === "stop"),
    area: { measured, planned, field: fieldArea, sent: sent ?? null, share },
    comments,
    planAfter,
  }
}

// --- A neutral record: everything we hold, for Agworld to map on their side ---

export function buildJobRecord(input: HandoverInput): any {
  const { record, link, job } = input
  const speed = avgSpeedKmh(record)
  const rate = workRateHaPerHour(record)
  return {
    source: "AgSKAN",
    schema: "agskan.field-record/1",
    record_id: record.id,
    trail_id: record.trailId,
    field: {
      agskan_field_id: record.fieldId,
      name: record.fieldName ?? link?.name ?? null,
      agworld_field_id: link?.agworldFieldId ?? null,
      agworld_field_boundary_id: link?.boundaryId ?? null,
      field_area_ha: link?.areaHa ?? null,
    },
    agworld_job: job
      ? {
          id: job.row.id,
          type: job.row.kind,
          name: job.row.name,
          number: job.row.number,
        }
      : null,
    started_at: record.startTime,
    completed_at: record.endTime,
    working_time_seconds: record.durationSeconds,
    area_covered_ha: record.areaHa,
    share_of_field:
      record.areaHa && link?.areaHa
        ? Math.round((record.areaHa / link.areaHa) * 1000) / 1000
        : null,
    distance_km: record.distanceKm,
    average_speed_kmh: speed ? Math.round(speed * 10) / 10 : null,
    work_rate_ha_per_hour: rate ? Math.round(rate * 10) / 10 : null,
    operator: record.operatorName,
    machine: {
      name: record.machine,
      type: record.vehicleType,
      working_width_m: record.swathWidth,
    },
    visits: record.intervals.map((iv) => ({
      entered_at: iv.entry_time,
      left_at: iv.exit_time,
      area_ha: iv.area_hectares ?? null,
      distance_km: iv.distance_km ?? null,
      seconds: iv.duration_seconds ?? null,
    })),
    trail: record.path ?? "<GeoJSON LineString of the trail inside the field>",
  }
}

// --- v2 frame: an info card Agworld shows against a place or a field crop ---

export function buildFrame(
  input: HandoverInput,
  centre: [number, number] | null,
): any {
  const { record, link, job } = input
  const speed = avgSpeedKmh(record)
  const items: Array<{ field: string; value: string; accent?: string }> = [
    { field: "Field", value: record.fieldName ?? link?.name ?? "–" },
    { field: "Date", value: fmtDate(record.startTime) },
    {
      field: "Area covered",
      value: record.areaHa ? `${num(record.areaHa, 2)} ha` : "–",
      accent: "green",
    },
    { field: "Working time", value: fmtDuration(record.durationSeconds) },
    { field: "Operator", value: record.operatorName ?? "–" },
    { field: "Machine", value: record.machine ?? "–" },
    { field: "Average speed", value: speed ? `${num(speed, 1)} km/h` : "–" },
  ]
  if (job) items.unshift({ field: "Job", value: job.row.name })
  return {
    data: {
      type: "frames",
      attributes: {
        name: `AgSKAN: ${job?.row.name ?? workName(record)}`,
        type: "AgSKAN field record",
        metadata: {
          agskan_record_id: record.id,
          agworld_job_id: job?.row.id ?? "",
        },
        contexts: centre
          ? [{ type: "location", lat: centre[1], lng: centre[0] }]
          : [],
        content: [
          { type: "text", text: buildComments(record) },
          { type: "data_table", table_style: "expanded", items },
        ],
      },
      relationships: {
        grower: { data: { type: "growers", id: "<grower number>" } },
      },
    },
  }
}

// --- v2 layer: a picture laid over the field ---

export function buildLayer(
  input: HandoverInput,
  bounds: { west: number; south: number; east: number; north: number } | null,
): any {
  const { record, link, job } = input
  const speed = avgSpeedKmh(record)
  const covered = record.areaHa ?? 0
  const missed = link?.areaHa ? Math.max(0, link.areaHa - covered) : null
  const legend = [
    {
      color: "#17a34a",
      area_scalar: Math.round(covered * 100) / 100,
      area_units: "ha",
      label: "Covered",
    },
  ]
  if (missed !== null) {
    legend.push({
      color: "#d4d4d4",
      area_scalar: Math.round(missed * 100) / 100,
      area_units: "ha",
      label: "Not covered",
    })
  }
  return {
    data: {
      type: "layers",
      attributes: {
        name: `AgSKAN coverage: ${record.fieldName ?? link?.name ?? "field"} ${fmtDate(record.startTime)}`,
        category: "Machinery Data",
        subcategory: "Coverage",
        description: job
          ? `Coverage recorded by AgSKAN for "${job.row.name}".`
          : "Coverage recorded by AgSKAN.",
        northeast_lat: bounds?.north ?? null,
        northeast_lng: bounds?.east ?? null,
        southwest_lat: bounds?.south ?? null,
        southwest_lng: bounds?.west ?? null,
        sourced_at: record.endTime ?? record.startTime,
        legend_data: legend,
        layer_information: [
          { label: "Operator", value: record.operatorName ?? "–" },
          { label: "Machine", value: record.machine ?? "–" },
          { label: "Working width", value: widthText(record) ?? "–" },
          {
            label: "Average speed",
            value: speed ? `${num(speed, 1)} km/h` : "–",
          },
          { label: "Working time", value: fmtDuration(record.durationSeconds) },
        ],
        image_encoded: "<the coverage picture below, as a Base64 PNG>",
      },
      relationships: {
        grower: { data: { type: "growers", id: "<grower number>" } },
      },
    },
  }
}

/** Product totals for the area we would send: rate × area, for per-area lines. */
export function lineTotalFor(line: JobLine, areaHa: number | null): string {
  const rate = scalar(line.rate)
  const units = (line.rate as any)?.units as string | undefined
  if (!rate || !areaHa || !units || !units.endsWith("/ha")) return "–"
  return `${num(rate * areaHa, 1)} ${units.slice(0, -3)}`
}
