// src/lib/agworld/jobs.ts
// Reading jobs (plans, work orders, recommendations, actuals) from Agworld v3.
// Lists come back as summaries; a job's areas, rates and totals need one call
// per line, which `loadJob` does and caches.

import type { AgworldAccount } from "$lib/api/agworldApi"
import { agGet, agMany, growerPath, rel, rels, type AgParams } from "./client"
import { demoJob, isDemoId, realId } from "./demoSeason"
import { JOB_KINDS, kindOfId, scalar, type JobKind } from "./format"

export interface JobRow {
  id: string
  kind: JobKind
  name: string
  /** Plans, work orders and recommendations carry a status. Actuals are simply done. */
  status: string
  dueAt: string | null
  startedAt: string | null
  completedAt: string | null
  createdAt: string | null
  updatedAt: string | null
  number: string | null
  tags: string[]
  totalCost: unknown
  costPerArea: unknown
  parentId: string | null
  fieldIds: string[]
  productIds: string[]
  seedingIds: string[]
  operationIds: string[]
  operatorIds: string[]
  assetIds: string[]
  weatherIds: string[]
  problemIds: string[]
  raw: any
}

export function toJobRow(resource: any): JobRow {
  const a = resource.attributes ?? {}
  const kind = kindOfId(resource.id) ?? "actual"
  return {
    id: resource.id,
    kind,
    name: a.name ?? "(no name)",
    status: a.status ?? (kind === "actual" ? "done" : ""),
    dueAt: a.due_at ?? null,
    startedAt: a.started_at ?? null,
    completedAt: a.completed_at ?? null,
    createdAt: a.created_at ?? null,
    updatedAt: a.updated_at ?? null,
    number: a.identification_number ?? null,
    tags: Array.isArray(a.tags) ? a.tags : [],
    totalCost: a.total_cost ?? null,
    costPerArea: a.total_cost_per_area ?? null,
    parentId: rel(resource, "parent_activity"),
    fieldIds: rels(resource, "fields"),
    productIds: rels(resource, "product_applications"),
    seedingIds: rels(resource, "seedings"),
    operationIds: rels(resource, "operations"),
    operatorIds: rels(resource, "operator_users"),
    assetIds: rels(resource, "assets"),
    weatherIds: rels(resource, "weather_records"),
    problemIds: rels(resource, "problems"),
    raw: resource,
  }
}

/** What a job is mostly about, from the lines it carries. */
export function jobFlavour(row: JobRow): string {
  const parts: string[] = []
  if (row.productIds.length)
    parts.push(
      `${row.productIds.length} product${row.productIds.length > 1 ? "s" : ""}`,
    )
  if (row.seedingIds.length) parts.push("seeding")
  if (row.operationIds.length)
    parts.push(
      `${row.operationIds.length} operation${row.operationIds.length > 1 ? "s" : ""}`,
    )
  return parts.join(" · ") || "no inputs"
}

export interface JobListQuery {
  kind: JobKind
  status?: string
  seasonId?: string
  boundaryId?: string
  parentId?: string
  search?: string
  page?: number
  size?: number
}

export async function listJobs(
  account: AgworldAccount,
  query: JobListQuery,
): Promise<{
  ok: boolean
  rows: JobRow[]
  total: number | null
  error?: string
}> {
  const def = JOB_KINDS[query.kind]
  const params: AgParams = {
    "page[size]": query.size ?? 25,
    "page[number]": query.page ?? 1,
    "stats[total]": "count",
    sort: query.kind === "actual" ? "-completed_at" : "-due_at",
    "filter[season_id]": query.seasonId,
    "filter[field_boundary_id]": query.boundaryId,
    "filter[name]": query.search,
  }
  if (query.kind === "actual") params["filter[parent_id]"] = query.parentId
  else params["filter[status]"] = query.status
  const r = await agGet(account, growerPath(account, def.path), params)
  if (!r.ok) return { ok: false, rows: [], total: null, error: r.error }
  return {
    ok: true,
    rows: (r.json?.data ?? []).map(toJobRow),
    total: typeof r.total === "number" ? r.total : null,
  }
}

// --- One job in full ---

export interface JobField {
  id: string
  name: string
  area: number | null
  areaRatio: number | null
  boundaryId: string | null
  seasonId: string | null
  raw: any
}

export interface JobLine {
  id: string
  kind: "product" | "seeding" | "operation"
  name: string
  rate: unknown
  mixMethod: string | null
  total: unknown
  unitCost: unknown
  totalCost: unknown
  sortOrder: number | null
  /** The catalogue item this line points at (product, crop variety, operation). */
  refId: string | null
  refType: string | null
  raw: any
}

export interface JobFull {
  row: JobRow
  resource: any
  area: unknown
  comments: string | null
  spray: Array<{ label: string; value: unknown }>
  costs: Array<{ label: string; value: unknown }>
  fields: JobField[]
  lines: JobLine[]
  operators: Array<{ id: string; name: string; userId: string | null }>
  assets: Array<{ id: string; name: string; assetId: string | null }>
  weather: any[]
  problems: any[]
  parent: JobRow | null
  children: JobRow[]
  /** Lines that failed to load, so the sheet can say so rather than show less. */
  missing: number
}

function total(a: any): unknown {
  for (const key of [
    "total_volume",
    "total_weight",
    "total_area",
    "total_time",
    "total_count",
  ]) {
    const n = scalar(a?.[key])
    if (n) return a[key]
  }
  return null
}

function toLine(resource: any, kind: JobLine["kind"]): JobLine {
  const a = resource.attributes ?? {}
  const refName =
    kind === "product"
      ? "product"
      : kind === "seeding"
        ? "crop_variety"
        : "operation"
  const ref = resource.relationships?.[refName]?.data ?? null
  return {
    id: resource.id,
    kind,
    name: a.name ?? "(no name)",
    rate: a.application_rate ?? null,
    mixMethod: a.mix_method ?? null,
    total: total(a),
    unitCost: a.unit_cost ?? null,
    totalCost: a.total_cost ?? null,
    sortOrder: typeof a.sort_order === "number" ? a.sort_order : null,
    refId: ref?.id ?? null,
    refType: ref?.type ?? null,
    raw: resource,
  }
}

const jobCache = new Map<string, Promise<JobFull | null>>()

export function forgetJobs() {
  jobCache.clear()
}

export function loadJob(
  account: AgworldAccount,
  id: string,
): Promise<JobFull | null> {
  // A stand-in job (see demoSeason.ts) is the real one read as usual, then
  // dressed as its copy. Nothing extra is asked of Agworld.
  if (isDemoId(id))
    return loadJob(account, realId(id)).then((full) =>
      full ? demoJob(full) : null,
    )
  const key = `${account.id}|${id}`
  let hit = jobCache.get(key)
  if (!hit) {
    hit = loadJobUncached(account, id).catch(() => null)
    jobCache.set(key, hit)
    hit.then((v) => {
      if (!v) jobCache.delete(key)
    })
  }
  return hit
}

async function loadJobUncached(
  account: AgworldAccount,
  id: string,
): Promise<JobFull | null> {
  const kind = kindOfId(id)
  if (!kind) return null
  const g = (rest: string) => growerPath(account, rest)
  const main = await agGet(account, g(`${JOB_KINDS[kind].path}/${id}`))
  if (!main.ok) return null
  const resource = main.json.data
  const row = toJobRow(resource)
  const a = resource.attributes ?? {}

  const [
    fields,
    products,
    seedings,
    operations,
    operators,
    assets,
    weather,
    problems,
  ] = await Promise.all([
    agMany(
      account,
      row.fieldIds.map((x) => g(`/activity-fields/${x}`)),
    ),
    agMany(
      account,
      row.productIds.map((x) => g(`/activity-product-applications/${x}`)),
    ),
    agMany(
      account,
      row.seedingIds.map((x) => g(`/activity-seedings/${x}`)),
    ),
    agMany(
      account,
      row.operationIds.map((x) => g(`/activity-operations/${x}`)),
    ),
    agMany(
      account,
      row.operatorIds.map((x) => g(`/activity-operator-users/${x}`)),
    ),
    agMany(
      account,
      row.assetIds.map((x) => g(`/activity-assets/${x}`)),
    ),
    agMany(
      account,
      row.weatherIds.map((x) => g(`/activity-weather-records/${x}`)),
    ),
    agMany(
      account,
      row.problemIds.map((x) => g(`/activity-problems/${x}`)),
    ),
  ])

  // The chain: what this came from, and what was recorded against it.
  let parent: JobRow | null = null
  if (row.parentId) {
    const pk = kindOfId(row.parentId)
    if (pk) {
      const p = await agGet(account, g(`${JOB_KINDS[pk].path}/${row.parentId}`))
      if (p.ok) parent = toJobRow(p.json.data)
    }
  }
  let children: JobRow[] = []
  if (kind !== "actual") {
    const kids = await agGet(account, g("/actuals"), {
      "filter[parent_id]": id,
      "page[size]": 50,
      sort: "-completed_at",
    })
    if (kids.ok) children = (kids.json?.data ?? []).map(toJobRow)
  }

  const all = [
    fields,
    products,
    seedings,
    operations,
    operators,
    assets,
    weather,
    problems,
  ]
  const missing = all.reduce((n, list) => n + list.filter((x) => !x).length, 0)

  const lines: JobLine[] = [
    ...products.filter(Boolean).map((x) => toLine(x, "product")),
    ...seedings.filter(Boolean).map((x) => toLine(x, "seeding")),
    ...operations.filter(Boolean).map((x) => toLine(x, "operation")),
  ].sort((x, y) => (x.sortOrder ?? 99) - (y.sortOrder ?? 99))

  return {
    row,
    resource,
    area: a.area ?? null,
    comments: a.comments ?? null,
    spray: [
      { label: "Water rate", value: a.total_application_rate },
      { label: "Tank size", value: a.tank_size },
      {
        label: "Nozzle",
        value: a.nozzle_type ? String(a.nozzle_type).replace(/_/g, " ") : null,
      },
      { label: "Droplet size", value: a.droplet_size },
      { label: "Spray band", value: a.spray_band },
      { label: "Skip row", value: a.skip_row },
    ].filter(
      (x) => x.value !== null && x.value !== undefined && scalar(x.value) !== 0,
    ),
    costs: [
      { label: "Chemical", value: a.chemical_cost },
      { label: "Fertiliser", value: a.fertiliser_cost },
      { label: "Seed", value: a.seed_cost },
      { label: "Operations", value: a.operation_cost },
      { label: "Water", value: a.water_cost },
    ].filter((x) => scalar(x.value)),
    fields: fields.filter(Boolean).map((f: any) => ({
      id: f.id,
      name: f.attributes?.name ?? "(no name)",
      area: scalar(f.attributes?.area),
      areaRatio:
        typeof f.attributes?.area_ratio === "number"
          ? f.attributes.area_ratio
          : null,
      boundaryId: rel(f, "field_boundary"),
      seasonId: rel(f, "season"),
      raw: f,
    })),
    lines,
    operators: operators.filter(Boolean).map((o: any) => ({
      id: o.id,
      name: o.attributes?.name ?? "(no name)",
      userId: rel(o, "operator_user"),
    })),
    assets: assets.filter(Boolean).map((x: any) => ({
      id: x.id,
      name: x.attributes?.name ?? "(no name)",
      assetId: rel(x, "asset"),
    })),
    weather: weather.filter(Boolean),
    problems: problems.filter(Boolean),
    parent,
    children,
    missing,
  }
}

/** Hectares recorded against a plan by its actuals, as a share of the plan's own area. */
export function coveredShare(
  planArea: number | null,
  actualAreas: Array<number | null>,
): number | null {
  if (!planArea) return null
  const done = actualAreas.reduce<number>((s, x) => s + (x ?? 0), 0)
  return done / planArea
}

// --- Seasons ---

export interface Season {
  id: string
  name: string
  year: number
  from: string
  to: string
}

export async function loadSeasons(account: AgworldAccount): Promise<Season[]> {
  const r = await agGet(account, growerPath(account, "/seasons"), {
    "page[size]": 100,
  })
  if (!r.ok) return []
  return (r.json?.data ?? [])
    .map((s: any) => ({
      id: s.id,
      name: s.attributes?.name ?? String(s.attributes?.production_year ?? ""),
      year: s.attributes?.production_year ?? 0,
      from: s.attributes?.from_date ?? "",
      to: s.attributes?.to_date ?? "",
    }))
    .sort((x: Season, y: Season) => y.year - x.year)
}

/** The season a date falls in; else the newest season that has started. */
export function seasonFor(
  seasons: Season[],
  iso: string | null | undefined,
): Season | null {
  if (!seasons.length) return null
  const day = (iso ? new Date(iso) : new Date()).toISOString().slice(0, 10)
  return (
    seasons.find((s) => s.from <= day && day <= s.to) ??
    seasons.find((s) => s.from <= day) ??
    seasons[0]
  )
}

// --- Everything Agworld holds for one field ---

export interface FieldJobs {
  ok: boolean
  rows: JobRow[]
  /** True when a list was longer than one page, so some jobs are missing. */
  partial: boolean
  error?: string
}

/**
 * Plans, work orders, recommendations and actuals for one Agworld field
 * (FLD-…), across every season that touches the period. A field has a new
 * boundary each season and jobs hang off the boundary, so this is one list
 * call a kind a season (four, unless `kinds` asks for fewer).
 */
export async function loadFieldJobs(
  account: AgworldAccount,
  fieldId: string,
  from: number | null,
  to: number | null,
  kinds: JobKind[] = ["plan", "work_order", "recommendation", "actual"],
): Promise<FieldJobs> {
  const [bounds, seasons] = await Promise.all([
    agGet(account, growerPath(account, "/field-boundaries"), {
      "filter[field_id]": fieldId,
      "page[size]": 50,
    }),
    loadSeasons(account),
  ])
  if (!bounds.ok)
    return { ok: false, rows: [], partial: false, error: bounds.error }
  const seasonById = new Map(seasons.map((s) => [s.id, s]))
  const day = (t: number) => new Date(t).toISOString().slice(0, 10)
  const wanted: string[] = (bounds.json?.data ?? [])
    .filter((b: any) => {
      const s = seasonById.get(rel(b, "season") ?? "")
      if (!s || !s.from || !s.to) return true
      return (
        (to === null || s.from <= day(to)) &&
        (from === null || s.to >= day(from))
      )
    })
    .map((b: any) => b.id)

  const lists = await Promise.all(
    wanted.flatMap((boundaryId) =>
      kinds.map((kind) => listJobs(account, { kind, boundaryId, size: 100 })),
    ),
  )
  const seen = new Set<string>()
  const rows: JobRow[] = []
  let partial = false
  for (const list of lists) {
    if (!list.ok) continue
    if (list.total !== null && list.total > list.rows.length) partial = true
    for (const row of list.rows) {
      if (seen.has(row.id)) continue
      seen.add(row.id)
      rows.push(row)
    }
  }
  const failed = lists.find((l) => !l.ok)
  if (failed && !rows.length)
    return { ok: false, rows: [], partial: false, error: failed.error }
  return { ok: true, rows, partial }
}
