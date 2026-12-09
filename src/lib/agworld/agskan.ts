// src/lib/agworld/agskan.ts
// AgSKAN's own side of the Agworld link, read from Supabase: which of our
// fields line up with theirs, and the field records our trails produce.
// Read-only.

import { supabase } from "$lib/supabaseClient"
import type { AgworldAccount } from "$lib/api/agworldApi"
import type { AgskanRecord, FieldLink } from "./handover"
import { matchFields } from "./match"
import { groupRecords, likelyWork, machineName } from "./records"

import type { RawTrail } from "./passes"
export { groupRecords, likelyWork, machineName }

export interface FieldLinks {
  list: FieldLink[]
  /** By AgSKAN field id. */
  byAgskanField: Map<string, FieldLink>
  /** By the row id in our `agworld_fields` cache (what `agworld_records` points at). */
  byCacheId: Map<string, FieldLink>
  /** By Agworld field id (FLD-…). */
  byAgworldField: Map<string, FieldLink>
  /** The fields on the linked AgSKAN map, with their shapes. */
  agskanFields: AgskanField[]
  error?: string
}

/**
 * Agworld's fields as we last saved them (this season's boundaries), each
 * lined up with the AgSKAN field on the same ground. The line-up is worked out
 * from the shapes here: no link between the two is stored.
 */
export async function loadFieldLinks(
  account: AgworldAccount,
): Promise<FieldLinks> {
  const out: FieldLinks = {
    list: [],
    byAgskanField: new Map(),
    byCacheId: new Map(),
    byAgworldField: new Map(),
    agskanFields: [],
  }
  const [{ data, error }, agskanFields] = await Promise.all([
    cacheQuery(account),
    loadAgskanFields(account.linkedMapId),
  ])
  out.agskanFields = agskanFields
  if (error) {
    out.error = error.message
    return out
  }
  const matches = matchFields(
    (data ?? []).map((row: any) => ({
      id: row.id,
      name: row.agworld_field_name || row.name || "",
      boundary: row.boundary ?? null,
      areaHa:
        row.area !== null && row.area !== undefined ? Number(row.area) : null,
    })),
    agskanFields.map((f) => ({
      id: f.id,
      name: f.name,
      boundary: f.boundary,
      areaHa: f.areaHa,
    })),
  )
  const agskanFor = new Map(matches.map((m) => [m.agworldId, m.agskanId]))
  for (const row of data ?? []) {
    const link: FieldLink = {
      agskanFieldId: agskanFor.get(row.id) ?? null,
      agworldFieldId: row.agworld_field_ref ?? null,
      boundaryId: row.properties?.agworld_boundary_id ?? null,
      name: row.agworld_field_name || row.name || "(no name)",
      farmName: row.farm_name ?? row.properties?.farm_name ?? null,
      areaHa:
        row.area !== null && row.area !== undefined ? Number(row.area) : null,
      productionYear:
        row.production_year ?? row.properties?.production_year ?? null,
      cropType: row.crop_type ?? row.properties?.crop_type ?? null,
      boundary: row.boundary ?? null,
    }
    out.list.push(link)
    if (link.agskanFieldId && !out.byAgskanField.has(link.agskanFieldId))
      out.byAgskanField.set(link.agskanFieldId, link)
    if (link.agworldFieldId) out.byAgworldField.set(link.agworldFieldId, link)
    out.byCacheId.set(row.id, link)
  }
  return out
}

function cacheQuery(account: AgworldAccount) {
  return supabase
    .from("agworld_fields")
    .select(
      "id, field_id, agworld_field_ref, agworld_field_name, name, area, farm_name, crop_type, production_year, properties, boundary",
    )
    .eq("account_id", account.id)
}

export interface AgskanField {
  id: string
  name: string
  areaHa: number | null
  boundary: any | null
}

/** The fields drawn on the AgSKAN map this account is linked to. */
export async function loadAgskanFields(
  mapId: string | undefined,
): Promise<AgskanField[]> {
  if (!mapId) return []
  const { data, error } = await supabase
    .from("fields")
    .select("field_id, name, area, boundary")
    .eq("map_id", mapId)
  if (error) return []
  return (data ?? []).map((f: any) => ({
    id: f.field_id,
    name: f.name ?? "(no name)",
    areaHa: f.area !== null && f.area !== undefined ? Number(f.area) : null,
    boundary: f.boundary ?? null,
  }))
}

const RECORD_COLUMNS =
  "id, trail_id, field_id, operator_name, start_time, end_time, duration_seconds, area_hectares, distance_km, vehicle_type, swath_width"

function toRecord(
  row: any,
  source: AgskanRecord["source"],
  link: FieldLink | null,
  fieldName: string | null,
): AgskanRecord {
  return {
    id: row.id,
    source,
    trailId: row.trail_id ?? null,
    fieldId: row.field_id ?? link?.agskanFieldId ?? null,
    fieldName: fieldName ?? row.agworld_field_name ?? link?.name ?? null,
    startTime: row.start_time,
    endTime: row.end_time ?? null,
    durationSeconds: row.duration_seconds ?? null,
    areaHa:
      row.area_hectares !== null && row.area_hectares !== undefined
        ? Number(row.area_hectares)
        : null,
    distanceKm:
      row.distance_km !== null && row.distance_km !== undefined
        ? Number(row.distance_km)
        : null,
    operatorName: row.operator_name ?? null,
    vehicleType: row.vehicle_type ?? null,
    machine: machineName(row.vehicle_type),
    swathWidth:
      row.swath_width !== null && row.swath_width !== undefined
        ? Number(row.swath_width)
        : null,
    intervals: Array.isArray(row.intervals) ? row.intervals : [],
    path: null,
  }
}

export interface AgskanRecords {
  records: AgskanRecord[]
  /** Where they came from, so the screen can say so. */
  source: AgskanRecord["source"] | null
  /** The link each record's field resolves to. */
  linkFor: (r: AgskanRecord) => FieldLink | null
  error?: string
}

/**
 * Field records for the linked map. The full set lives in `spray_records`,
 * which only the map's own members can read; `agworld_records` is the copy
 * already matched to Agworld fields, and is the fallback.
 */
export async function loadAgskanRecords(
  account: AgworldAccount,
  links: FieldLinks,
  limit = 600,
): Promise<AgskanRecords> {
  const linkById = new Map<string, FieldLink | null>()
  const linkFor = (r: AgskanRecord) =>
    linkById.get(r.id) ??
    (r.fieldId ? (links.byAgskanField.get(r.fieldId) ?? null) : null)

  if (account.linkedMapId) {
    const { data, error } = await supabase
      .from("spray_records")
      .select(RECORD_COLUMNS + ", intervals")
      .eq("master_map_id", account.linkedMapId)
      .order("start_time", { ascending: false })
      .limit(limit)
    if (!error && data && data.length) {
      const names = new Map<string, string>()
      for (const f of links.agskanFields) names.set(f.id, f.name)
      const records = (data as any[]).map((row) => {
        const link = row.field_id
          ? (links.byAgskanField.get(row.field_id) ?? null)
          : null
        return toRecord(
          row,
          "spray_records",
          link,
          row.field_id ? (names.get(row.field_id) ?? null) : null,
        )
      })
      return { records, source: "spray_records", linkFor }
    }
  }

  const { data, error } = await supabase
    .from("agworld_records")
    .select(RECORD_COLUMNS + ", agworld_field_id, agworld_field_name")
    .eq("account_id", account.id)
    .not("start_time", "is", null)
    .order("start_time", { ascending: false })
    .limit(limit)
  if (error) return { records: [], source: null, linkFor, error: error.message }
  const records = ((data as any[]) ?? []).map((row) => {
    const link =
      links.byCacheId.get(row.agworld_field_id) ??
      (row.field_id ? (links.byAgskanField.get(row.field_id) ?? null) : null)
    const rec = toRecord(row, "agworld_records", link, null)
    linkById.set(rec.id, link)
    return rec
  })
  return { records, source: records.length ? "agworld_records" : null, linkFor }
}

/** The trail inside the field for one record. Fetched only when a record is opened. */
export async function loadRecordPath(
  record: AgskanRecord,
): Promise<any | null> {
  if (record.parts && record.parts.length > 1) {
    // A joined job: every part's trail, as one multi-line. Capped so a long job stays quick.
    const paths = await Promise.all(
      record.parts
        .slice(0, 40)
        .map((p) => loadRecordPath({ ...p, parts: undefined })),
    )
    const lines: number[][][] = []
    for (const p of paths) {
      if (p?.type === "LineString") lines.push(p.coordinates)
      else if (p?.type === "MultiLineString") lines.push(...p.coordinates)
    }
    return lines.length ? { type: "MultiLineString", coordinates: lines } : null
  }
  const { data, error } = await supabase
    .from(record.source)
    .select("field_path")
    .eq("id", record.id)
    .maybeSingle()
  if (error || !data) return null
  const path = (data as any).field_path
  return path?.type === "Feature" ? path.geometry : (path ?? null)
}

/**
 * Every trail that went into a field, with its timed points in and just
 * around it. One read-only database function does the looking: it runs under
 * the signed-in person's own rights and changes nothing.
 */
export async function loadFieldTrails(
  fieldId: string,
  from?: string | null,
  to?: string | null,
): Promise<{ trails: RawTrail[]; error: string | null }> {
  const args: Record<string, string> = { p_field_id: fieldId }
  if (from) args.p_from = from
  if (to) args.p_to = to
  const { data, error } = await supabase.rpc("field_trail_passes", args, {
    get: true,
  })
  if (error) return { trails: [], error: error.message }
  return { trails: ((data as any)?.trails ?? []) as RawTrail[], error: null }
}
