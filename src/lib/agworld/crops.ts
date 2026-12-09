// src/lib/agworld/crops.ts
// What is growing in a field, season by season, as Agworld has it.
// Pure: the loading lives in fields.ts.

export interface FieldCrop {
  id: string
  /** Crop type, e.g. "Wheat". */
  crop: string
  /** The season this crop belongs to, epoch ms. */
  from: number
  to: number
  planted: number | null
  harvested: number | null
  /** Share of the field under this crop, 0..1, when Agworld says. */
  share: number | null
  /** Agworld's own year for the season, when known. */
  year?: number | null
}

export interface SeasonCrop {
  /** The season's year, as a label. */
  year: number
  from: number
  to: number
  /** Crop names, largest share first. One name unless the field is split. */
  crops: string[]
  planted: number | null
  harvested: number | null
}

const ms = (iso: unknown): number | null => {
  if (typeof iso !== "string" || !iso) return null
  const t = new Date(iso).getTime()
  return Number.isFinite(t) ? t : null
}

/**
 * One Agworld field-crop record, or null when it names no crop or season.
 * A list gives only the crop and a link to its season, so the season's own
 * dates are used when the record carries none.
 */
export function toFieldCrop(
  resource: any,
  season?: { from: string; to: string; year: number } | null,
): FieldCrop | null {
  const a = resource?.attributes ?? {}
  const crop = (a.crop_type?.name ?? a.name ?? "").trim()
  const from = ms(a.from_date) ?? ms(season?.from)
  // A season's last day is given as a date: count the whole day.
  const to =
    ms(a.to_date) ??
    (ms(season?.to) !== null
      ? ms(season?.to)! + (season!.to.length <= 10 ? 86_400_000 - 1 : 0)
      : null)
  if (!crop || from === null || to === null) return null
  return {
    year: season?.year ?? null,
    id: resource.id,
    crop,
    from,
    to,
    planted: ms(a.planting_date),
    harvested: ms(a.harvest_date),
    share: typeof a.area_ratio === "number" ? a.area_ratio : null,
  }
}

/**
 * A season is named for the year it ends in: July 2025 to June 2026 and
 * January to December 2026 are both "2026".
 */
export function seasonYear(to: number): number {
  // A day back, in UTC, so "31 Dec 23:59 UTC" is not next year over here.
  return new Date(to - 86_400_000).getUTCFullYear()
}

/** Crops joined by season, oldest first. */
export function cropsBySeason(crops: FieldCrop[]): SeasonCrop[] {
  const seasons = new Map<string, SeasonCrop & { parts: FieldCrop[] }>()
  for (const c of crops) {
    const key = `${c.from}|${c.to}`
    let s = seasons.get(key)
    if (!s) {
      s = {
        year: c.year ?? seasonYear(c.to),
        from: c.from,
        to: c.to,
        crops: [],
        planted: null,
        harvested: null,
        parts: [],
      }
      seasons.set(key, s)
    }
    s.parts.push(c)
    if (c.planted !== null)
      s.planted = Math.min(s.planted ?? c.planted, c.planted)
    if (c.harvested !== null)
      s.harvested = Math.max(s.harvested ?? c.harvested, c.harvested)
  }
  return [...seasons.values()]
    .map(({ parts, ...s }) => ({
      ...s,
      crops: [
        ...new Set(
          parts
            .sort((a, b) => (b.share ?? 0) - (a.share ?? 0))
            .map((p) => p.crop),
        ),
      ],
    }))
    .sort((a, b) => a.from - b.from)
}

/** The seasons that touch a stretch of time (null means open-ended). */
export function seasonsIn(
  seasons: SeasonCrop[],
  from: number | null,
  to: number | null,
): SeasonCrop[] {
  return seasons.filter(
    (s) => (to === null || s.from < to) && (from === null || s.to >= from),
  )
}

/** The season a moment falls in. */
export function seasonAt(seasons: SeasonCrop[], t: number): SeasonCrop | null {
  return seasons.find((s) => t >= s.from && t <= s.to) ?? null
}

const COLOURS: Array<[RegExp, string]> = [
  [/canola|rape|mustard/i, "#f2d21b"],
  [/wheat|triticale|rye\b|durum/i, "#e0aa3e"],
  [/barley/i, "#d9bf77"],
  [/oat/i, "#e6d5a8"],
  [/lupin|pea|bean|lentil|chickpea|vetch|pulse/i, "#9b8cf0"],
  [/pasture|clover|medic|serradella|grass|hay|fodder|lucerne/i, "#6cc070"],
  [/fallow|chem|brown manure/i, "#a8a29e"],
]

/** A colour for a crop's badge. All are light enough for dark text. */
export function cropColour(name: string): string {
  return COLOURS.find(([re]) => re.test(name))?.[1] ?? "#8ed1a5"
}
