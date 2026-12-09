// src/lib/agworld/fields.ts
// Agworld's fields for one season, with shape, farm and crop, read live.
// Names and links come from v3; the shapes come from v2, whose boundary list
// carries the shape (v3 would need one call per field).

import type { AgworldAccount } from "$lib/api/agworldApi"
import { agGet, agListAll, growerPath, rel } from "./client"
import { loadSeasons, type Season } from "./jobs"
import { toFieldCrop, type FieldCrop } from "./crops"

export interface SeasonField {
  /** Boundary id for this season (FLB-…). What a job points at. */
  boundaryId: string
  /** The field itself (FLD-…), the same across seasons. */
  fieldId: string | null
  name: string
  farmName: string | null
  crop: string | null
  areaHa: number | null
  boundary: any | null
}

export interface SeasonFields {
  ok: boolean
  fields: SeasonField[]
  /** How many came back without a shape. */
  noShape: number
  error?: string
}

function midSeason(season: Season): string {
  const from = new Date(season.from).getTime()
  const to = new Date(season.to).getTime()
  return new Date((from + to) / 2).toISOString().slice(0, 10)
}

export async function loadSeasonFields(
  account: AgworldAccount,
  season: Season,
): Promise<SeasonFields> {
  const g = (rest: string) => growerPath(account, rest)
  const [boundaries, fields, farms, crops, shapes] = await Promise.all([
    agListAll(account, g("/field-boundaries"), {
      "filter[season_id]": season.id,
    }),
    agListAll(account, g("/fields")),
    agListAll(account, g("/farms")),
    agListAll(account, g("/field-crops"), { "filter[season_id]": season.id }),
    agListAll(account, "/api/field_boundaries", {
      "filter[active_at]": midSeason(season),
    }),
  ])
  if (!boundaries.ok)
    return { ok: false, fields: [], noShape: 0, error: boundaries.error }

  const farmName = new Map<string, string>()
  for (const f of farms.rows) farmName.set(f.id, f.attributes?.name ?? "")
  const fieldInfo = new Map<string, { name: string; farm: string | null }>()
  for (const f of fields.rows) {
    const farmId = rel(f, "farm")
    fieldInfo.set(f.id, {
      name: f.attributes?.name ?? "(no name)",
      farm: farmId ? (farmName.get(farmId) ?? null) : null,
    })
  }
  const cropFor = new Map<string, string>()
  for (const c of crops.rows) {
    const b = rel(c, "field_boundary")
    const name = c.attributes?.crop_type?.name
    if (b && name && !cropFor.has(b)) cropFor.set(b, name)
  }
  const shapeFor = new Map<string, { boundary: any; area: number | null }>()
  for (const s of shapes.rows) {
    const a = s.attributes ?? {}
    if (a.ulid)
      shapeFor.set(a.ulid, {
        boundary: a.boundary ?? null,
        area: a.area_scalar !== undefined ? Number(a.area_scalar) : null,
      })
  }

  const out: SeasonField[] = boundaries.rows.map((b: any) => {
    const fieldId = rel(b, "field")
    const info = fieldId ? fieldInfo.get(fieldId) : undefined
    const shape = shapeFor.get(b.id)
    return {
      boundaryId: b.id,
      fieldId,
      name: info?.name ?? "(no name)",
      farmName: info?.farm ?? null,
      crop: cropFor.get(b.id) ?? null,
      areaHa: shape?.area ?? null,
      boundary: shape?.boundary ?? null,
    }
  })
  out.sort(
    (x, y) =>
      (x.farmName ?? "").localeCompare(y.farmName ?? "") ||
      x.name.localeCompare(y.name, undefined, { numeric: true }),
  )
  return {
    ok: true,
    fields: out,
    noShape: out.filter((f) => !f.boundary).length,
  }
}

/** The boundary a field has in a given season (a job must name the right season's). */
export async function boundaryForSeason(
  account: AgworldAccount,
  fieldId: string,
  seasonId: string,
): Promise<string | null> {
  const r = await agGet(account, growerPath(account, "/field-boundaries"), {
    "filter[field_id]": fieldId,
    "filter[season_id]": seasonId,
    "page[size]": 5,
  })
  return r.ok ? (r.json?.data?.[0]?.id ?? null) : null
}

/**
 * What Agworld says is growing in one field (FLD-…), every season it has.
 * One list call, plus the seasons for their proper year.
 */
export async function loadFieldCrops(
  account: AgworldAccount,
  fieldId: string,
): Promise<{ ok: boolean; crops: FieldCrop[]; error?: string }> {
  const [list, seasons] = await Promise.all([
    agListAll(
      account,
      growerPath(account, "/field-crops"),
      { "filter[field_id]": fieldId },
      { maxPages: 3 },
    ),
    loadSeasons(account),
  ])
  if (!list.ok) return { ok: false, crops: [], error: list.error }
  const seasonById = new Map(seasons.map((s) => [s.id, s]))
  const crops: FieldCrop[] = []
  for (const row of list.rows) {
    const crop = toFieldCrop(row, seasonById.get(rel(row, "season") ?? ""))
    if (crop) crops.push(crop)
  }
  return { ok: true, crops }
}
